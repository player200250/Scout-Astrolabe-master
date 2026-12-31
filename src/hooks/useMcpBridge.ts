// src/hooks/useMcpBridge.ts
//
// 主視窗這一端的 Claude Code（MCP）接線，見 docs/adr/0010-claude-code-mcp-bridge.md。
// main 轉來請求 → 這裡再驗一次參數 → 讀取用純函式算、寫入交給既有 handler → 回覆。
//
// 請求一律排隊、一個做完才做下一個：寫入 handler 是從 React state 的 boards 算新 snapshot，
// 連續兩次寫同一塊板時，第二次必須等第一次的 setBoards 生效，否則會拿舊 snapshot 把第一次蓋掉
// （Claude 很常一口氣勾好幾項）。所以寫完會等 boards 換新再處理下一個。

import { useEffect, useRef } from 'react'
import { db } from '../db'
import type { BoardRecord, DeletedCardRecord } from '../db'
import { parseMcpArgs, listBoards, readBoard, searchCards, listTodos, readCard, listTrash, checkTrashTarget, planJournalWrite, checkTodoTarget, planCardUpdate, checkMoveTarget, resolveFolder } from '../utils/mcpTools'
import type { TodoItemInput } from '../utils/quickCaptureCard'
import { findJournalCard } from '../utils/journalCards'
import { emitAppEvent } from '../utils/appEvents'
import type { McpRequest, McpResult } from '../utils/mcpTools'
import type { TodoChange } from './useTodoEdits'
import { getTodayStr } from '../utils/date'
import { blobToBase64, renderBoardImage } from '../utils/boardImage'
import { onMcpRequest, sendMcpResponse, setMcpReady } from '../platform/mcpBridge'

export interface McpBridgeHandlers {
    onAddToInbox: (text: string) => string | null
    onEditTodo: (boardId: string, shapeId: string, todoId: string, change: TodoChange) => boolean
    onSaveJournal: (boardId: string, dateStr: string, html: string, shapeId: string | null) => void
    onTrashCard: (boardId: string, shapeId: string) => Promise<boolean>
    onAddTodoCard: (boardId: string, title: string, items: TodoItemInput[]) =>
        { boardId: string; cardId: string; todos: { todoId: string; text: string; dueDate: string | null }[] } | null
    onAddTodoItem: (boardId: string, shapeId: string, text: string, dueDate: string | null) => string | null
    onUpdateCardText: (boardId: string, shapeId: string, text: string) => boolean
    onMoveCard: (shapeId: string, fromBoardId: string, toBoardId: string) => boolean
    onCreateBoard: (name: string, folderId: string | null) => BoardRecord
    onRestoreCard: (shapeId: string, boardId: string | null) => Promise<{ boardId: string; boardName: string } | string>
}

/** 寫完等 boards 換新最多等多久；逾時照樣往下（寧可慢，不要卡死整條佇列） */
const SETTLE_TIMEOUT_MS = 1000

export function useMcpBridge(boards: BoardRecord[], loading: boolean, handlers: McpBridgeHandlers): void {
    const boardsRef = useRef(boards)
    const handlersRef = useRef(handlers)
    const settleRef = useRef<(() => void) | null>(null)
    useEffect(() => {
        boardsRef.current = boards
        handlersRef.current = handlers
    })
    useEffect(() => {
        settleRef.current?.()
        settleRef.current = null
    }, [boards])

    useEffect(() => {
        if (loading) return
        setMcpReady(true)
        return () => setMcpReady(false)
    }, [loading])

    useEffect(() => {
        let queue = Promise.resolve()

        const waitForBoards = () => new Promise<void>(resolve => {
            const timer = setTimeout(resolve, SETTLE_TIMEOUT_MS)
            settleRef.current = () => { clearTimeout(timer); resolve() }
        })

        const run = async (req: McpRequest): Promise<McpResult> => {
            const args = parseMcpArgs(req.tool, req.args)
            if (typeof args === 'string') return { ok: false, error: args }
            const boards = boardsRef.current
            const h = handlersRef.current
            switch (args.tool) {
                case 'list_boards': return { ok: true, data: listBoards(boards) }
                case 'read_board': return readBoard(boards, args.boardId)
                case 'search_cards': return { ok: true, data: searchCards(boards, args.query) }
                case 'list_todos': return { ok: true, data: listTodos(boards, args.filter, getTodayStr()) }
                case 'read_card': return readCard(boards, args.boardId, args.cardId)
                case 'list_trash': {
                    const records: DeletedCardRecord[] = await db.table('deletedCards').toArray()
                    return { ok: true, data: listTrash(boards, records) }
                }
                case 'view_board': {
                    const board = boards.find(b => b.id === args.boardId && !b.deletedAt)
                    if (!board) return { ok: false, error: `找不到白板 ${args.boardId}（可能在垃圾桶）` }
                    const image = board.snapshot ? await renderBoardImage(board.snapshot, args.region ?? undefined) : null
                    if (!image) return { ok: false, error: args.region ? '這個範圍裡沒有東西' : '這塊白板是空的' }
                    const { blob, ...info } = image
                    return { ok: true, data: { boardId: board.id, name: board.name, ...info, image: await blobToBase64(blob) } }
                }
                case 'write_journal': {
                    const plan = planJournalWrite(boards, args.date, args.text, args.mode)
                    if (!plan.ok) return plan
                    const settled = waitForBoards()
                    h.onSaveJournal(plan.boardId, args.date, plan.html, plan.shapeId)
                    await settled
                    // 復盤中心若正開著這一天，叫它把新內容讀回來；不然使用者下一次打字會用舊內容蓋掉
                    emitAppEvent('journal-written-externally', { dateKey: args.date })
                    const card = findJournalCard(boardsRef.current, args.date)
                    return { ok: true, data: { boardId: plan.boardId, cardId: card?.shapeId ?? null, created: plan.shapeId === null } }
                }
                case 'trash_card': {
                    const problem = checkTrashTarget(boards, args.boardId, args.cardId)
                    if (problem) return { ok: false, error: problem }
                    const settled = waitForBoards()
                    if (!await h.onTrashCard(args.boardId, args.cardId)) {
                        settleRef.current = null
                        return { ok: false, error: '移到垃圾桶失敗（卡片可能剛被刪掉）' }
                    }
                    await settled
                    return { ok: true, data: { trashed: true, note: '已移到垃圾桶，使用者可從垃圾桶還原' } }
                }
                case 'add_to_inbox': {
                    const settled = waitForBoards()
                    const cardId = h.onAddToInbox(args.text)
                    if (!cardId) { settleRef.current = null; return { ok: false, error: '找不到收件匣' } }
                    await settled
                    return { ok: true, data: { cardId } }
                }
                case 'add_todo_card': {
                    const target = checkTodoTarget(boards, args.boardId)
                    if (!target.ok) return target
                    const settled = waitForBoards()
                    const created = h.onAddTodoCard(target.board.id, args.title, args.items)
                    if (!created) { settleRef.current = null; return { ok: false, error: '建立待辦卡失敗（白板可能剛被刪掉）' } }
                    await settled
                    return { ok: true, data: created }
                }
                case 'add_todo_item': {
                    const target = checkTodoTarget(boards, args.boardId, args.cardId)
                    if (!target.ok) return target
                    const settled = waitForBoards()
                    const todoId = h.onAddTodoItem(args.boardId, args.cardId, args.text, args.dueDate)
                    if (!todoId) { settleRef.current = null; return { ok: false, error: '追加失敗（卡片可能剛被刪掉）' } }
                    await settled
                    return { ok: true, data: { todoId } }
                }
                case 'update_card': {
                    const plan = planCardUpdate(boards, args.boardId, args.cardId, args.text, args.mode)
                    if (!plan.ok) return plan
                    const settled = waitForBoards()
                    if (!h.onUpdateCardText(plan.boardId, plan.shapeId, plan.text)) {
                        settleRef.current = null
                        return { ok: false, error: '修改失敗（卡片可能剛被刪掉）' }
                    }
                    await settled
                    return { ok: true, data: { updated: true, type: plan.type, mode: args.mode } }
                }
                case 'move_card': {
                    const problem = checkMoveTarget(boards, args.cardId, args.fromBoardId, args.toBoardId)
                    if (problem) return { ok: false, error: problem }
                    const settled = waitForBoards()
                    if (!h.onMoveCard(args.cardId, args.fromBoardId, args.toBoardId)) {
                        settleRef.current = null
                        return { ok: false, error: '搬移失敗（卡片或白板可能剛被刪掉）' }
                    }
                    await settled
                    const to = boardsRef.current.find(b => b.id === args.toBoardId)
                    const note = to?.isInbox ? '卡片 id 不變；已放回收件匣畫布' : '卡片 id 不變；已放進目標白板的暫存區，使用者打開那塊板從左側暫存區拖上畫布'
                    return { ok: true, data: { moved: true, toBoardName: to?.name ?? null, note } }
                }
                case 'create_board': {
                    const folder = resolveFolder(boards, args.folder)
                    if (!folder.ok) return folder
                    const settled = waitForBoards()
                    const created = h.onCreateBoard(args.name, folder.folderId)
                    await settled
                    // 同名會自動加編號（同手動新增），要告訴 Claude 實際的名字
                    return { ok: true, data: { boardId: created.id, name: created.name, renamed: created.name !== args.name, folder: folder.folderName } }
                }
                case 'restore_card': {
                    const settled = waitForBoards()
                    const restored = await h.onRestoreCard(args.cardId, args.boardId)
                    if (typeof restored === 'string') { settleRef.current = null; return { ok: false, error: restored } }
                    await settled
                    return { ok: true, data: { restored: true, boardId: restored.boardId, boardName: restored.boardName } }
                }
                case 'set_todo_checked':
                case 'set_todo_due':
                case 'set_todo_paused': {
                    const change: TodoChange = args.tool === 'set_todo_checked' ? { checked: args.checked }
                        : args.tool === 'set_todo_paused' ? { paused: args.paused }
                        : { dueDate: args.dueDate }
                    const settled = waitForBoards()
                    if (!h.onEditTodo(args.boardId, args.cardId, args.todoId, change)) {
                        settleRef.current = null
                        return {
                            ok: false,
                            error: args.tool === 'set_todo_paused'
                                // 狀態沒變也會走到這裡（已勾的不能暫緩、本來就是這個狀態）
                                ? '沒有改到：找不到這個待辦，或它已勾選（已勾的不能暫緩），或本來就是這個狀態'
                                : '找不到這個待辦（白板、卡片或項目 id 不對，或白板在垃圾桶）',
                        }
                    }
                    await settled
                    return { ok: true, data: { done: true } }
                }
            }
        }

        return onMcpRequest(req => {
            queue = queue.then(async () => {
                let result: McpResult
                try { result = await run(req) } catch (err) { result = { ok: false, error: `主視窗執行失敗：${String(err)}` } }
                sendMcpResponse(req.id, result)
            })
        })
    }, [])
}
