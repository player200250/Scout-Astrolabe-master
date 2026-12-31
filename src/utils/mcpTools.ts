// src/utils/mcpTools.ts
//
// Claude Code（MCP）與主視窗之間的契約，以及讀取工具的計算。見 docs/adr/0010-claude-code-mcp-bridge.md。
//
// 邊界同 Scout Desktop：主視窗是唯一的寫入者。main process 只驗 token、檢查工具名稱與大小、轉送；
// 參數的完整檢查在這裡（parseMcpArgs），寫入交給主視窗既有的 handler。
//
// 本檔是純函式（不碰 React、Dexie、tldraw 執行期），才能直接在 vitest 裡測。

import type { BoardRecord } from '../db'
import { getCardShapes, getSnapshotStore } from './snapshot'
import { boardHasLiveTasks } from './todoScan'
import { buildCardSearchText, buildSearchIndex, searchFromIndex } from './searchIndex'
import type { SnapshotTodo } from './snapshot'
import { isOverdue, isOpenDueToday } from './dueStatus'
import { isPausedTodo } from './todoPause'
import { findJournalCard } from './journalCards'
import { plainTextToHtml } from './snapshotPatch'
import { TRASH_EXPIRE_MS } from '../constants'

export const MCP_TOOL_NAMES = [
    'list_boards', 'read_board', 'search_cards', 'list_todos',
    'read_card', 'list_trash', 'view_board',
    'add_to_inbox', 'set_todo_checked', 'set_todo_due', 'set_todo_paused',
    'write_journal', 'trash_card',
    'add_todo_card', 'add_todo_item',
    'update_card', 'move_card', 'create_board', 'restore_card',
] as const
export type McpToolName = typeof MCP_TOOL_NAMES[number]

/** main → 主視窗的請求；id 由 main 產生，回應要帶回同一個 id */
export interface McpRequest {
    id: string
    tool: string
    args: unknown
}

export type McpResult = { ok: true; data: unknown } | { ok: false; error: string }

/** 新增卡片文字長度上限（同 Scout Desktop 的快速筆記） */
export const MCP_TEXT_MAX = 5000
export const MCP_QUERY_MAX = 200
/** read_board 每張卡的文字上限：整塊板一次回給 Claude，太長會吃光對話空間 */
export const MCP_CARD_TEXT_MAX = 2000
export const MCP_TODO_LIMIT = 200
/** list_trash 最多回幾張卡（最新的在前） */
export const MCP_TRASH_LIMIT = 100
/** read_card 的全文上限：一張卡正常不會到這麼長，只是防萬一 */
export const MCP_READ_CARD_MAX = 20000
/** add_todo_card／add_todo_item：一張卡最多一次建幾項、每項最多幾字、卡片標題最多幾字 */
export const MCP_TODO_ITEMS_MAX = 50
export const MCP_TODO_TEXT_MAX = 500
export const MCP_TODO_TITLE_MAX = 200

export type JournalWriteMode = 'replace' | 'append'
/** update_card 能改的卡片型別：本來就是「一段文字」的卡 */
export const MCP_EDITABLE_CARD_TYPES = ['text', 'sticky', 'heading', 'todo'] as const
/** 標題卡與待辦卡的標題是單行輸入框 */
export const MCP_CARD_TITLE_MAX = 200
export const MCP_BOARD_NAME_MAX = 100

/** open／overdue／today 不含暫緩項目；paused＝只列暫緩中的；all＝全部 */
export type TodoFilter = 'overdue' | 'today' | 'open' | 'paused' | 'all'

export type McpArgs =
    | { tool: 'list_boards' }
    | { tool: 'read_board'; boardId: string }
    | { tool: 'search_cards'; query: string }
    | { tool: 'list_todos'; filter: TodoFilter }
    | { tool: 'add_to_inbox'; text: string }
    | { tool: 'set_todo_checked'; boardId: string; cardId: string; todoId: string; checked: boolean }
    | { tool: 'set_todo_due'; boardId: string; cardId: string; todoId: string; dueDate: string | null }
    | { tool: 'set_todo_paused'; boardId: string; cardId: string; todoId: string; paused: boolean }
    | { tool: 'read_card'; boardId: string; cardId: string }
    | { tool: 'list_trash' }
    | { tool: 'view_board'; boardId: string; region: { x: number; y: number; w: number; h: number } | null }
    | { tool: 'trash_card'; boardId: string; cardId: string }
    | { tool: 'write_journal'; date: string; text: string; mode: JournalWriteMode | null }
    | { tool: 'add_todo_card'; boardId: string | null; title: string; items: { text: string; dueDate: string | null }[] }
    | { tool: 'add_todo_item'; boardId: string; cardId: string; text: string; dueDate: string | null }
    | { tool: 'update_card'; boardId: string; cardId: string; text: string; mode: JournalWriteMode }
    | { tool: 'move_card'; cardId: string; fromBoardId: string; toBoardId: string }
    | { tool: 'create_board'; name: string; folder: string | null }
    | { tool: 'restore_card'; cardId: string; boardId: string | null }

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function str(v: unknown, max = 200): string | null {
    if (typeof v !== 'string') return null
    const s = v.trim()
    return s && s.length <= max ? s : null
}

/** 檢查工具名稱與參數；不合格回錯誤訊息字串（會原樣顯示給 Claude） */
export function parseMcpArgs(tool: string, raw: unknown): McpArgs | string {
    const a = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    switch (tool) {
        case 'list_boards':
        case 'list_trash':
            return { tool }
        case 'read_board': {
            const boardId = str(a.boardId)
            return boardId ? { tool, boardId } : '缺少 boardId'
        }
        case 'view_board': {
            const boardId = str(a.boardId)
            if (!boardId) return '缺少 boardId'
            if (a.region === undefined || a.region === null) return { tool, boardId, region: null }
            const { x, y, w, h } = a.region as Record<string, unknown>
            const n = [x, y, w, h]
            if (!n.every(v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e7) || (w as number) < 1 || (h as number) < 1) {
                return 'region 要有 x、y、w、h 四個數字（白板座標），w、h 至少 1'
            }
            return { tool, boardId, region: { x, y, w, h } as { x: number; y: number; w: number; h: number } }
        }
        case 'search_cards': {
            const query = str(a.query, MCP_QUERY_MAX)
            return query ? { tool, query } : `query 要是 1–${MCP_QUERY_MAX} 字`
        }
        case 'list_todos': {
            const filter = a.filter ?? 'open'
            return filter === 'overdue' || filter === 'today' || filter === 'open' || filter === 'paused' || filter === 'all'
                ? { tool, filter }
                : 'filter 只能是 overdue／today／open／paused／all'
        }
        case 'add_to_inbox': {
            const text = str(a.text, MCP_TEXT_MAX)
            return text ? { tool, text } : `text 要是 1–${MCP_TEXT_MAX} 字`
        }
        case 'set_todo_checked':
        case 'set_todo_due':
        case 'set_todo_paused': {
            const boardId = str(a.boardId), cardId = str(a.cardId), todoId = str(a.todoId)
            if (!boardId || !cardId || !todoId) return '缺少 boardId／cardId／todoId'
            if (tool === 'set_todo_paused') {
                return typeof a.paused === 'boolean' ? { tool, boardId, cardId, todoId, paused: a.paused } : 'paused 要是 true 或 false'
            }
            if (tool === 'set_todo_checked') {
                return typeof a.checked === 'boolean' ? { tool, boardId, cardId, todoId, checked: a.checked } : 'checked 要是 true 或 false'
            }
            const dueDate = a.dueDate ?? null
            if (dueDate !== null && !(typeof dueDate === 'string' && DATE_PATTERN.test(dueDate))) return 'dueDate 要是 YYYY-MM-DD 或 null'
            return { tool, boardId, cardId, todoId, dueDate }
        }
        case 'read_card':
        case 'trash_card': {
            const boardId = str(a.boardId), cardId = str(a.cardId)
            return boardId && cardId ? { tool, boardId, cardId } : '缺少 boardId／cardId'
        }
        case 'write_journal': {
            const date = a.date
            if (!(typeof date === 'string' && DATE_PATTERN.test(date) && isRealDate(date))) return 'date 要是 YYYY-MM-DD'
            const text = str(a.text, MCP_TEXT_MAX)
            if (!text) return `text 要是 1–${MCP_TEXT_MAX} 字`
            const mode = a.mode ?? null
            if (mode !== null && mode !== 'replace' && mode !== 'append') return 'mode 只能是 replace 或 append'
            return { tool, date, text, mode }
        }
        case 'add_todo_card': {
            let boardId: string | null = null
            if (a.boardId !== undefined && a.boardId !== null) {
                boardId = str(a.boardId)
                if (!boardId) return 'boardId 要是白板 id（不給就放收件匣）'
            }
            let title = ''
            if (a.title !== undefined && a.title !== null) {
                if (typeof a.title !== 'string' || a.title.trim().length > MCP_TODO_TITLE_MAX) return `title 最多 ${MCP_TODO_TITLE_MAX} 字`
                title = a.title.trim()
            }
            if (!Array.isArray(a.items) || a.items.length === 0 || a.items.length > MCP_TODO_ITEMS_MAX) {
                return `items 要是 1–${MCP_TODO_ITEMS_MAX} 項的陣列`
            }
            const items: { text: string; dueDate: string | null }[] = []
            for (const [i, raw] of a.items.entries()) {
                const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
                const text = str(item.text, MCP_TODO_TEXT_MAX)
                if (!text) return `第 ${i + 1} 項：text 要是 1–${MCP_TODO_TEXT_MAX} 字`
                const dueDate = parseDue(item.dueDate)
                if (dueDate === undefined) return `第 ${i + 1} 項：dueDate 要是 YYYY-MM-DD 或 null`
                items.push({ text, dueDate })
            }
            return { tool, boardId, title, items }
        }
        case 'add_todo_item': {
            const boardId = str(a.boardId), cardId = str(a.cardId)
            if (!boardId || !cardId) return '缺少 boardId／cardId'
            const text = str(a.text, MCP_TODO_TEXT_MAX)
            if (!text) return `text 要是 1–${MCP_TODO_TEXT_MAX} 字`
            const dueDate = parseDue(a.dueDate)
            if (dueDate === undefined) return 'dueDate 要是 YYYY-MM-DD 或 null'
            return { tool, boardId, cardId, text, dueDate }
        }
        case 'update_card': {
            const boardId = str(a.boardId), cardId = str(a.cardId)
            if (!boardId || !cardId) return '缺少 boardId／cardId'
            // 不 trim 內文，避免把使用者刻意留的換行吃掉；只擋全空白
            if (typeof a.text !== 'string' || !a.text.trim() || a.text.length > MCP_TEXT_MAX) return `text 要是 1–${MCP_TEXT_MAX} 字`
            const mode = a.mode ?? 'replace'
            if (mode !== 'replace' && mode !== 'append') return 'mode 只能是 replace 或 append'
            return { tool, boardId, cardId, text: a.text.replace(/\r\n?/g, '\n'), mode }
        }
        case 'move_card': {
            const cardId = str(a.cardId), fromBoardId = str(a.fromBoardId), toBoardId = str(a.toBoardId)
            if (!cardId || !fromBoardId || !toBoardId) return '缺少 cardId／fromBoardId／toBoardId'
            if (fromBoardId === toBoardId) return 'fromBoardId 和 toBoardId 是同一塊白板'
            return { tool, cardId, fromBoardId, toBoardId }
        }
        case 'create_board': {
            const name = str(a.name, MCP_BOARD_NAME_MAX)
            if (!name) return `name 要是 1–${MCP_BOARD_NAME_MAX} 字`
            let folder: string | null = null
            if (a.folder !== undefined && a.folder !== null) {
                folder = str(a.folder)
                if (!folder) return 'folder 要是資料夾名稱或 id（不給＝不放資料夾）'
            }
            return { tool, name, folder }
        }
        case 'restore_card': {
            const cardId = str(a.cardId)
            if (!cardId) return '缺少 cardId'
            let boardId: string | null = null
            if (a.boardId !== undefined && a.boardId !== null) {
                boardId = str(a.boardId)
                if (!boardId) return 'boardId 要是白板 id（選填）'
            }
            return { tool, cardId, boardId }
        }
        default:
            return `沒有這個工具：${tool}`
    }
}

/** 選填的到期日：沒給／null → null；合格 → 原字串；不合格 → undefined */
function parseDue(v: unknown): string | null | undefined {
    if (v === undefined || v === null) return null
    return typeof v === 'string' && DATE_PATTERN.test(v) && isRealDate(v) ? v : undefined
}

/** 2026-02-30 這種格式對、日期不存在的擋掉 */
function isRealDate(s: string): boolean {
    const d = new Date(`${s}T00:00:00Z`)
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

function clip(s: string, max: number): string {
    return s.length <= max ? s : `${s.slice(0, max)}…（後面省略）`
}

function boardKind(b: BoardRecord): string {
    if (b.isInbox) return 'inbox'
    if (b.isJournal) return 'journal'
    if (b.isHome) return 'home'
    if (b.isFolder) return 'folder'
    return 'board'
}

const live = (boards: BoardRecord[]) => boards.filter(b => !b.deletedAt)

export function listBoards(boards: BoardRecord[]) {
    const all = live(boards)
    const folderName = new Map(all.filter(b => b.isFolder).map(b => [b.id, b.name]))
    return all.map(b => ({
        id: b.id,
        name: b.name,
        kind: boardKind(b),
        folder: b.folderId ? folderName.get(b.folderId) ?? null : null,
        cardCount: b.isFolder ? 0 : getCardShapes(b.snapshot).length,
        updatedAt: new Date(b.updatedAt).toISOString(),
    }))
}

function todosOf(todos: SnapshotTodo[] = []) {
    return todos.map(t => ({ todoId: t.id, text: t.text, checked: !!t.checked, dueDate: t.dueDate || null, ...(isPausedTodo(t) ? { paused: true } : {}) }))
}

export function readBoard(boards: BoardRecord[], boardId: string): McpResult {
    const all = live(boards)
    const board = all.find(b => b.id === boardId)
    if (!board) return { ok: false, error: `找不到白板 ${boardId}（可能在垃圾桶）` }
    const names = new Map(all.map(b => [b.id, b.name]))
    const cards = getCardShapes(board.snapshot).map(shape => {
        const props = shape.props
        const { preview } = buildCardSearchText(props, names)
        return {
            cardId: shape.id,
            type: props.type ?? 'text',
            text: clip(preview, MCP_CARD_TEXT_MAX),
            tags: Array.isArray(props.tags) ? props.tags : [],
            ...(props.type === 'todo' ? { todos: todosOf(props.todos) } : {}),
        }
    })
    const strokes = board.snapshot ? Object.values(getSnapshotStore(board.snapshot)).filter(r => r.typeName === 'shape' && r.type === 'draw').length : 0
    return {
        ok: true,
        data: {
            boardId: board.id, name: board.name, kind: boardKind(board), cards,
            // 畫筆寫的字這裡讀不到，要提醒 Claude 還有東西沒看到
            ...(strokes ? { drawings: { strokes, note: '這塊白板有畫筆筆跡（可能是手寫字），這裡讀不到，請用 view_board 看圖' } } : {}),
        },
    }
}

export function searchCards(boards: BoardRecord[], query: string) {
    const { results, total } = searchFromIndex(buildSearchIndex(live(boards)), query)
    return {
        total,
        results: results.map(r => ({ boardId: r.boardId, boardName: r.boardName, cardId: r.shapeId, type: r.type, text: clip(r.preview, 200) })),
    }
}

export function listTodos(boards: BoardRecord[], filter: TodoFilter, today: string) {
    const items = []
    // 跟任務中心同一個範圍：封存白板的待辦不列（boardHasLiveTasks）
    for (const board of boards.filter(boardHasLiveTasks)) {
        for (const shape of getCardShapes(board.snapshot)) {
            if (shape.props.type !== 'todo') continue
            for (const t of shape.props.todos ?? []) {
                // 舊資料有存成 "" 的（技術債板 RC11 等），對外一律回 null；只改回傳值、不改資料
                const due = t.dueDate || null
                const paused = isPausedTodo(t)
                // 暫緩中的不算逾期（任務中心也不列）
                const overdue = !paused && isOverdue(t, today)
                const keep = filter === 'all'
                    || (filter === 'paused' && paused)
                    || (filter === 'open' && !t.checked && !paused)
                    || (filter === 'overdue' && overdue)
                    || (filter === 'today' && !paused && isOpenDueToday(t, today))
                if (!keep) continue
                items.push({ boardId: board.id, boardName: board.name, cardId: shape.id, todoId: t.id, text: t.text, checked: !!t.checked, dueDate: due, isOverdue: overdue, paused })
            }
        }
    }
    // 有到期日的在前、依日期；沒到期日的排最後
    items.sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))
    return { total: items.length, items: items.slice(0, MCP_TODO_LIMIT) }
}

/**
 * HTML 轉純文字，**保留換行**（區塊結尾、`<br>` 換成 \n）。
 * stripHtml 會把換行收成空白，拿來給 Claude 讀全文就分不出段落。需要 DOM（同 stripHtml）。
 */
export function htmlToPlainLines(html: string): string {
    if (!html) return ''
    const marked = html
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|li|h[1-6]|tr|blockquote|pre)>/gi, '$&\n')
    const text = new DOMParser().parseFromString(marked, 'text/html').body.textContent ?? ''
    return text
        .split('\n')
        .map(line => line.replace(/[ \t\u00a0]+/g, ' ').trim())
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
}

const isoOrNull = (v: unknown) => typeof v === 'number' ? new Date(v).toISOString() : null

/** 讀一張卡的全文（read_board／search_cards 都會截斷） */
export function readCard(boards: BoardRecord[], boardId: string, cardId: string): McpResult {
    const board = live(boards).find(b => b.id === boardId)
    if (!board) return { ok: false, error: `找不到白板 ${boardId}（可能在垃圾桶）` }
    const shape = getCardShapes(board.snapshot).find(s => s.id === cardId)
    if (!shape) return { ok: false, error: `白板「${board.name}」上沒有卡片 ${cardId}` }
    const p = shape.props
    const type = p.type ?? 'text'
    const extra: Record<string, unknown> = {}
    if (type === 'todo') extra.todos = todosOf(p.todos)
    if (type === 'link') { extra.url = p.url ?? ''; extra.title = htmlToPlainLines(String(p.title ?? '')) }
    if (type === 'table') {
        const rows = (p.tableData as { cells?: { content?: string }[] }[] | undefined) ?? []
        extra.rows = rows.map(r => (r.cells ?? []).map(c => htmlToPlainLines(c.content ?? '')))
    }
    return {
        ok: true,
        data: {
            boardId: board.id, boardName: board.name, cardId: shape.id, type,
            text: clip(htmlToPlainLines(String(p.text ?? '')), MCP_READ_CARD_MAX),
            ...extra,
            tags: Array.isArray(p.tags) ? p.tags : [],
            journalDate: p.journalDate ?? null,
            cardStatus: p.cardStatus ?? 'none',
            priority: p.priority ?? 'none',
            createdAt: isoOrNull(shape.meta?.createdAt),
            updatedAt: isoOrNull(shape.meta?.updatedAt),
        },
    }
}

/** trash_card 前的檢查：卡片在不在、是不是活著的白板；可以丟回 null */
export function checkTrashTarget(boards: BoardRecord[], boardId: string, cardId: string): string | null {
    const board = live(boards).find(b => b.id === boardId)
    if (!board) return `找不到白板 ${boardId}（可能在垃圾桶）`
    if (!getCardShapes(board.snapshot).some(s => s.id === cardId)) return `白板「${board.name}」上沒有卡片 ${cardId}`
    return null
}

export type JournalWritePlan =
    | { ok: true; boardId: string; shapeId: string | null; html: string }
    | { ok: false; error: string }

/**
 * write_journal 要寫什麼、寫到哪。那天已經有日記時一定要指定 mode，
 * 免得 Claude 補寫時一不小心把使用者自己寫的整篇蓋掉。
 */
export function planJournalWrite(boards: BoardRecord[], date: string, text: string, mode: JournalWriteMode | null): JournalWritePlan {
    const all = live(boards)
    const journalBoard = all.find(b => b.isJournal)
    if (!journalBoard) return { ok: false, error: '沒有日誌白板（請使用者先在復盤中心建立）' }
    const html = plainTextToHtml(text.replace(/\r\n?/g, '\n'))
    const existing = findJournalCard(all, date)
    if (!existing) return { ok: true, boardId: journalBoard.id, shapeId: null, html }
    if (!mode) {
        return { ok: false, error: `${date} 已經有日記（${htmlToPlainLines(existing.text).length} 字）。要整篇換掉給 mode: "replace"，接在後面給 mode: "append"；不確定就先用 read_card 讀（boardId ${existing.boardId}、cardId ${existing.shapeId}）` }
    }
    return {
        ok: true, boardId: existing.boardId, shapeId: existing.shapeId,
        html: mode === 'append' ? existing.text + html : html,
    }
}

export type TodoTarget = { ok: true; board: BoardRecord } | { ok: false; error: string }

/**
 * add_todo_card／add_todo_item 的目標檢查。boardId 為 null＝收件匣。
 * 日誌板與主頁不收（日記走 write_journal；主頁不是放卡的地方）；有 cardId 時還要是待辦卡。
 */
export function checkTodoTarget(boards: BoardRecord[], boardId: string | null, cardId?: string): TodoTarget {
    const board = boardId === null ? boards.find(b => b.isInbox && !b.deletedAt) : boards.find(b => b.id === boardId)
    if (!board) return { ok: false, error: boardId === null ? '找不到收件匣' : `找不到白板 ${boardId}` }
    if (board.deletedAt) return { ok: false, error: `白板「${board.name}」在垃圾桶，不能寫入` }
    if (board.isJournal) return { ok: false, error: '不能寫進日誌白板（日記請用 write_journal）' }
    if (board.isHome) return { ok: false, error: '不能寫進主頁' }
    if (board.isFolder) return { ok: false, error: `「${board.name}」是資料夾，不是白板` }
    if (cardId !== undefined) {
        const shape = getCardShapes(board.snapshot).find(s => s.id === cardId)
        if (!shape) return { ok: false, error: `白板「${board.name}」上沒有卡片 ${cardId}` }
        if (shape.props.type !== 'todo') return { ok: false, error: `卡片 ${cardId} 不是待辦卡（是 ${shape.props.type ?? 'text'}）` }
    }
    return { ok: true, board }
}

export type CardUpdatePlan =
    | { ok: true; boardId: string; shapeId: string; type: string; text: string }
    | { ok: false; error: string }

/**
 * update_card 要把 props.text 換成什麼。只收文字卡、便利貼、標題卡、待辦卡（＝改卡片標題，不動項目）。
 * - 文字卡的 props.text 是 HTML：純文字轉成段落（原有的粗體、清單等格式會變成一般段落，工具說明有寫）
 * - 其他三種存純文字；標題卡與待辦標題是單行，換行收成空白、限 200 字
 * - 日記卡擋掉，請走 write_journal（它有「那天已經有日記」的保護）
 * 回傳的 text 就是要原樣存進 props.text 的值。
 */
export function planCardUpdate(boards: BoardRecord[], boardId: string, cardId: string, text: string, mode: JournalWriteMode): CardUpdatePlan {
    const board = live(boards).find(b => b.id === boardId)
    if (!board) return { ok: false, error: `找不到白板 ${boardId}（可能在垃圾桶）` }
    const shape = getCardShapes(board.snapshot).find(s => s.id === cardId)
    if (!shape) return { ok: false, error: `白板「${board.name}」上沒有卡片 ${cardId}` }
    const type = String(shape.props.type ?? 'text')
    if (type === 'journal') return { ok: false, error: '這是日記卡，請用 write_journal 改' }
    if (!(MCP_EDITABLE_CARD_TYPES as readonly string[]).includes(type)) {
        return { ok: false, error: `update_card 只能改文字卡、便利貼、標題卡、待辦卡的標題；這張是 ${type}` }
    }
    const old = String(shape.props.text ?? '')
    if (type === 'text') {
        const html = plainTextToHtml(text)
        return { ok: true, boardId, shapeId: cardId, type, text: mode === 'append' ? old + html : html }
    }
    if (type === 'sticky') {
        return { ok: true, boardId, shapeId: cardId, type, text: mode === 'append' && old ? `${old}\n${text}` : text }
    }
    // 標題卡、待辦卡標題：單行
    const line = text.replace(/\s*\n\s*/g, ' ').trim()
    const next = mode === 'append' && old ? `${old} ${line}` : line
    if (next.length > MCP_CARD_TITLE_MAX) return { ok: false, error: `${type === 'todo' ? '待辦卡標題' : '標題卡'}最多 ${MCP_CARD_TITLE_MAX} 字（改完會是 ${next.length} 字）` }
    return { ok: true, boardId, shapeId: cardId, type, text: next }
}

/**
 * move_card 前的檢查。目標的限制大致同「移到白板」對話框（MoveCardModal）：不收主頁、封存的板；
 * 另外擋資料夾、日誌板、垃圾桶裡的板。日記卡不搬（日誌靠它在日誌板上找當天的日記）。
 * 搬過去的卡會進目標板的暫存區（同手動「移到白板」）。收件匣例外可當目標（搬錯了要能搬回去）：
 * 收件匣沒有暫存區，卡直接放上畫布。
 */
export function checkMoveTarget(boards: BoardRecord[], cardId: string, fromBoardId: string, toBoardId: string): string | null {
    const all = live(boards)
    const from = all.find(b => b.id === fromBoardId)
    if (!from) return `找不到來源白板 ${fromBoardId}（可能在垃圾桶）`
    const shape = getCardShapes(from.snapshot).find(s => s.id === cardId)
    if (!shape) return `白板「${from.name}」上沒有卡片 ${cardId}`
    if (shape.props.type === 'journal') return '日記卡不能搬（它要留在日誌白板上）'
    const to = boards.find(b => b.id === toBoardId)
    if (!to) return `找不到目標白板 ${toBoardId}`
    if (to.deletedAt) return `目標白板「${to.name}」在垃圾桶`
    if (to.isFolder) return `「${to.name}」是資料夾，不是白板`
    if (to.isHome) return '不能搬進主頁'
    if (to.isJournal) return '不能搬進日誌白板'
    if (to.status === 'archived') return `目標白板「${to.name}」已封存`
    return null
}

/**
 * create_board 的資料夾：先比 id、再比名稱（只看資料夾，白板同名不算——「專案文件」就同時是白板和資料夾）。
 * 找不到不自動建資料夾（打錯字就多一個資料夾），回錯誤並列出現有資料夾。null＝不放資料夾。
 */
export function resolveFolder(boards: BoardRecord[], folder: string | null): { ok: true; folderId: string | null; folderName: string | null } | { ok: false; error: string } {
    if (folder === null) return { ok: true, folderId: null, folderName: null }
    const folders = live(boards).filter(b => b.isFolder)
    const byId = folders.find(f => f.id === folder)
    if (byId) return { ok: true, folderId: byId.id, folderName: byId.name }
    const byName = folders.filter(f => f.name === folder)
    if (byName.length === 1) return { ok: true, folderId: byName[0].id, folderName: byName[0].name }
    if (byName.length > 1) return { ok: false, error: `有 ${byName.length} 個資料夾都叫「${folder}」，請改給 id：${byName.map(f => f.id).join('、')}` }
    return { ok: false, error: `找不到資料夾「${folder}」（不會自動建立）。現有資料夾：${folders.map(f => f.name).join('、') || '（沒有）'}` }
}

/** 垃圾桶裡一張卡的記錄（DeletedCardRecord 中 restore_card 用得到的欄位） */
export interface TrashedCardInfo { id: string; shapeId: string; boardId: string; boardName: string; deletedAt: number }

export type RestorePlan = { ok: true; recordId: string; boardId: string; boardName: string } | { ok: false; error: string }

/**
 * restore_card 要還原哪一筆、還原到哪。卡片只回原本那塊白板（同垃圾桶面板）。
 * 同一張卡被丟過不只一次時取最新那筆；給了 boardId 就只看那塊板丟出來的。
 * 原白板在垃圾桶或已不存在 → 拒絕（請使用者先從垃圾桶還原白板）；卡已經在板上（例如被 Ctrl+Z 叫回來）→ 拒絕。
 */
export function planRestore(boards: BoardRecord[], trashed: TrashedCardInfo[], cardId: string, boardId: string | null): RestorePlan {
    const hits = trashed
        .filter(r => r.shapeId === cardId && (boardId === null || r.boardId === boardId))
        .sort((a, b) => b.deletedAt - a.deletedAt)
    const rec = hits[0]
    if (!rec) return { ok: false, error: `垃圾桶裡沒有卡片 ${cardId}${boardId ? `（從白板 ${boardId} 丟的）` : ''}；可能已還原、已過期或被永久刪除` }
    const board = boards.find(b => b.id === rec.boardId)
    if (!board) return { ok: false, error: `這張卡原本在「${rec.boardName}」，那塊白板已經不存在，無法還原` }
    if (board.deletedAt) return { ok: false, error: `這張卡原本在「${board.name}」，那塊白板也在垃圾桶；請使用者先從垃圾桶還原白板` }
    if (getCardShapes(board.snapshot).some(s => s.id === cardId)) return { ok: false, error: `卡片 ${cardId} 已經在白板「${board.name}」上了` }
    return { ok: true, recordId: rec.id, boardId: board.id, boardName: board.name }
}

/** list_trash 讀垃圾桶卡片需要的欄位（DeletedCardRecord 去掉 shapeData） */
export interface TrashedCardListInfo extends TrashedCardInfo { type: string; preview: string }

/**
 * list_trash：垃圾桶裡的卡（最新的在前，最多 MCP_TRASH_LIMIT 張）與白板。
 * 每張卡附 canRestore；不能還原時附原因（直接沿用 planRestore 的判斷，跟 restore_card 一致）。
 * preview 是丟進垃圾桶時存的 200 字截斷，只能拿來辨認是哪張卡，不是全文。
 */
export function listTrash(boards: BoardRecord[], trashed: TrashedCardListInfo[], limit = MCP_TRASH_LIMIT) {
    const sorted = [...trashed].sort((a, b) => b.deletedAt - a.deletedAt)
    const cards = sorted.slice(0, limit).map(r => {
        const plan = planRestore(boards, trashed, r.shapeId, r.boardId)
        const canRestore = plan.ok && plan.recordId === r.id
        const reason = plan.ok ? (canRestore ? null : '同一張卡之後又丟過一次，還原會用較新的那筆') : plan.error
        return {
            cardId: r.shapeId,
            boardId: r.boardId,
            boardName: r.boardName,
            type: r.type,
            preview: r.preview,
            deletedAt: new Date(r.deletedAt).toISOString(),
            expiresAt: new Date(r.deletedAt + TRASH_EXPIRE_MS).toISOString(),
            canRestore,
            ...(reason ? { reason } : {}),
        }
    })
    const trashedBoards = boards
        .filter(b => b.deletedAt)
        .sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
        .map(b => ({
            boardId: b.id,
            name: b.name,
            kind: boardKind(b),
            cardCount: getCardShapes(b.snapshot).length,
            deletedAt: new Date(b.deletedAt as number).toISOString(),
        }))
    return {
        cards,
        cardTotal: trashed.length,
        truncated: trashed.length > limit,
        boards: trashedBoards,
        note: '卡片可用 restore_card 還原；白板只能請使用者從垃圾桶面板還原。preview 是截斷的預覽，不是全文。',
    }
}
