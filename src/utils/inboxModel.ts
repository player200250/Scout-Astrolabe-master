// src/utils/inboxModel.ts
//
// 收件匣新版（開發 5 第一期，2026-12-26 規格卡）的純函式層。
//
// 資料照樣存在收件匣白板的 snapshot（不搬、不刪），只改顯示方式。新增的狀態都記在卡片 meta：
//   inboxKeepCount   保留了幾次（第 5 次起在詳情上方提醒）
//   inboxSnoozeUntil 延後到哪天（YYYY-MM-DD；拿回來時設成 null——tldraw 的 meta 只能合併、刪不掉鍵）
//   inboxDoneAt      「轉成任務」的時間：卡片留在收件匣白板（任務中心照樣看得到），只是不再列在清單裡
//   source           'claude'＝Claude（MCP）放的；沒有這個鍵的舊卡用開頭判斷，見 inboxSourceOf
// 「移到白板」「刪除」的卡已經離開收件匣，另外記在已處理紀錄（utils/inboxLog.ts）。
//
// 本檔不碰 React／tldraw 執行期／Dexie，才能直接在 vitest 測。

import type { TLEditorSnapshot } from 'tldraw'
import { getSnapshotStore } from './snapshot'
import { stripHtml } from './stringUtils'
import { triagePreview } from './inboxTriage'

export type InboxSource = 'claude' | 'me'
export type InboxFilter = 'all' | 'me' | 'claude'
export type InboxGroup = 'due' | 'today' | 'earlier'

/** 保留第幾次起在詳情上方提醒（規格：第 5 次起，只提醒、還是可以繼續保留） */
export const KEEP_REMIND_AT = 5
/** 清單上「保留 N 次」標籤從第幾次起改成橘色（規格：4 次以上） */
export const KEEP_WARN_AT = 4
/** 已處理保留幾天 */
export const PROCESSED_KEEP_DAYS = 3
export const PROCESSED_KEEP_MS = PROCESSED_KEEP_DAYS * 86400000

export interface InboxItem {
    shapeId: string
    type: string
    /** 清單第一行（純文字） */
    title: string
    /** 清單第二行（純文字，可能是空字串） */
    preview: string
    createdAt: number | null
    keepCount: number
    snoozeUntil: string | null
    /** 延後的日子到了（今天或更早）：排在清單最上面 */
    snoozeDue: boolean
    source: InboxSource
    group: InboxGroup
}

type Rec = { id: string; typeName?: string; type?: string; index?: string; props?: Record<string, unknown>; meta?: Record<string, unknown> | null }

const CLAUDE_PREFIX = /^\s*【(給 ?Claude|驗收結果|回覆|問題|MCP)/

/**
 * 誰放的。MCP 新增的卡 meta.source='claude'；舊卡沒有記，用開頭判斷（規格：
 * 【給 Claude…】【驗收結果】【回覆】【問題】【MCP 開頭算「Claude 放的」，其他算「我的」）。
 */
export function inboxSourceOf(props: Record<string, unknown>, meta: Record<string, unknown> | null | undefined): InboxSource {
    if (meta?.source === 'claude') return 'claude'
    if (meta?.source === 'me') return 'me'
    const text = stripHtml(String(props.text ?? props.title ?? ''))
    return CLAUDE_PREFIX.test(text) ? 'claude' : 'me'
}

export function inboxKeepCount(meta: Record<string, unknown> | null | undefined): number {
    const n = Number(meta?.inboxKeepCount)
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

export function inboxSnoozeUntil(meta: Record<string, unknown> | null | undefined): string | null {
    const v = meta?.inboxSnoozeUntil
    return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null
}

export function isInboxDone(meta: Record<string, unknown> | null | undefined): boolean {
    return typeof meta?.inboxDoneAt === 'number'
}

/** 本機時區的 YYYY-MM-DD（判斷「今天」分組用） */
function localDateStr(ms: number): string {
    const d = new Date(ms)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 清單上一列的兩行字 */
/**
 * 顯示用：標題開頭的【給 Claude Code】這類標記拆出來，不然真正的標題被擠掉（修正 8 項 #7）。
 * 只改顯示；搜尋、「我的／Claude 放的」照舊看原文。只有【】、後面沒字時不拆。
 */
export function splitBracketPrefix(title: string): { tag: string | null; rest: string } {
    const m = /^\s*【([^】]+)】\s*(.+)$/s.exec(title)
    if (!m || !m[2].trim()) return { tag: null, rest: title }
    return { tag: m[1].trim(), rest: m[2].trim() }
}

/** 詳情大標題：超過 60 字取前 60 字加 …（修正 8 項 #4） */
export function clipTitle(title: string, max = 60): string {
    const chars = [...title]
    return chars.length > max ? chars.slice(0, max).join('') + '…' : title
}

/** HTML 拆成一段一段的純文字（空段落不算） */
export function htmlLines(html: string): string[] {
    return html
        .split(/<\/(?:p|h[1-6]|li|div|blockquote|pre|tr)>|<br\s*\/?>/i)
        .map(part => stripHtml(part).trim())
        .filter(Boolean)
}

export function inboxLines(props: Record<string, unknown>): { title: string; preview: string } {
    if (props.type === 'todo') {
        const todos = (props.todos ?? []) as { text?: string; checked?: boolean }[]
        const title = stripHtml(String(props.text ?? '')).trim()
        const first = todos.find(t => (t.text ?? '').trim())?.text?.trim() ?? ''
        const done = todos.filter(t => t.checked).length
        return { title: title || first || '（空白待辦）', preview: `待辦 ${done}/${todos.length}${title && first ? ` · ${first}` : ''}` }
    }
    if (props.type === 'table') return { title: stripHtml(String(props.text ?? '')).trim() || '表格', preview: `${Math.max(0, ((props.tableData as unknown[]) ?? []).length - 1)} 列` }
    if (props.type === 'color') {
        const sw = (props.swatches ?? []) as { hex?: string }[]
        return { title: stripHtml(String(props.text ?? '')).trim() || '色票', preview: sw.map(s => s.hex).filter(Boolean).slice(0, 6).join('  ') }
    }
    if (props.type === 'link') {
        const title = String(props.title ?? '').trim()
        const url = String(props.url ?? '').trim()
        return { title: title || url || '（空白連結）', preview: title ? url : '' }
    }
    if (props.type === 'image') return { title: stripHtml(String(props.text ?? '')).trim() || '圖片', preview: '' }
    if (props.type === 'file') return { title: String(props.originalName ?? '檔案'), preview: '' }
    // 文字卡、日誌：第一段當標題、後面的段落當預覽（以前硬切前 60 字，第二行會從句子中間開始）
    if (props.type === 'text' || props.type === 'journal') {
        const lines = htmlLines(String(props.text ?? ''))
        if (!lines.length) return { title: '（空白）', preview: '' }
        return { title: lines[0], preview: lines.slice(1).join(' ') }
    }
    const { title, preview } = triagePreview(props)
    const t = (title ?? '').trim()
    const body = preview.replace(/\s+/g, ' ').trim()
    if (t) return { title: t, preview: body }
    if (!body) return { title: '（空白）', preview: '' }
    // 沒有標題：第一句當標題，其餘當預覽
    const cut = body.search(/[。！？\n]/)
    if (cut > 0 && cut < 60) return { title: body.slice(0, cut + 1), preview: body.slice(cut + 1).trim() }
    return { title: body.slice(0, 60), preview: body.length > 60 ? body.slice(60) : '' }
}

export interface InboxView {
    /** 清單（延後到期的在最上面，接著今天、較早；組內新的在上面） */
    items: InboxItem[]
    /** 延後中（還沒到期）：放清單最下面的「已處理」區，可以「拿回來」 */
    snoozed: InboxItem[]
    /** 收件匣裡不是卡片的東西（手繪、箭頭、框）有幾個：新畫面看不到，但不刪 */
    nonCardCount: number
}

/**
 * 由收件匣 snapshot 建出清單。filter 只篩 items（延後中照樣全列，數量少、而且要拿得回來）。
 */
export function buildInboxView(snapshot: TLEditorSnapshot | null, todayStr: string, filter: InboxFilter = 'all'): InboxView {
    if (!snapshot) return { items: [], snoozed: [], nonCardCount: 0 }
    const recs = Object.values(getSnapshotStore(snapshot)) as Rec[]
    return buildInboxViewFromRecords(recs, todayStr, filter)
}

/** 同 buildInboxView，吃 shape 陣列（editor.getCurrentPageShapes() 也能直接丟進來） */
export function buildInboxViewFromRecords(records: Rec[], todayStr: string, filter: InboxFilter = 'all'): InboxView {
    const shapes = records.filter(r => r.typeName === 'shape' || r.typeName === undefined)
    const cards = shapes.filter(r => r.type === 'card')
    const nonCardCount = shapes.length - cards.length
    const items: InboxItem[] = []
    const snoozed: InboxItem[] = []
    // fractional index 越後面越新：沒有 createdAt 的舊卡用它排
    const order = new Map(cards.slice().sort((a, b) => (a.index ?? '').localeCompare(b.index ?? '')).map((r, i) => [r.id, i]))
    for (const r of cards) {
        const props = r.props ?? {}
        const meta = r.meta ?? {}
        if (isInboxDone(meta)) continue
        const createdAt = typeof meta.createdAt === 'number' ? meta.createdAt : null
        const snoozeUntil = inboxSnoozeUntil(meta)
        const snoozeDue = snoozeUntil !== null && snoozeUntil <= todayStr
        const { title, preview } = inboxLines(props)
        const item: InboxItem = {
            shapeId: r.id,
            type: String(props.type ?? 'text'),
            title, preview, createdAt,
            keepCount: inboxKeepCount(meta),
            snoozeUntil, snoozeDue,
            source: inboxSourceOf(props, meta),
            group: snoozeDue ? 'due' : createdAt !== null && localDateStr(createdAt) === todayStr ? 'today' : 'earlier',
        }
        if (snoozeUntil !== null && !snoozeDue) snoozed.push(item)
        else items.push(item)
    }
    const rank = { due: 0, today: 1, earlier: 2 } as const
    const newer = (a: InboxItem, b: InboxItem) =>
        (b.createdAt ?? -1) - (a.createdAt ?? -1) || (order.get(b.shapeId) ?? 0) - (order.get(a.shapeId) ?? 0)
    items.sort((a, b) => rank[a.group] - rank[b.group] || newer(a, b))
    snoozed.sort((a, b) => (a.snoozeUntil ?? '').localeCompare(b.snoozeUntil ?? '') || newer(a, b))
    return {
        items: filter === 'all' ? items : items.filter(i => i.source === filter),
        snoozed,
        nonCardCount,
    }
}

/**
 * 側邊欄、主頁要顯示的收件匣張數：不含延後中（還沒到期）、不含已轉成任務的。
 */
export function inboxActiveCount(snapshot: TLEditorSnapshot | null, todayStr: string): number {
    return buildInboxView(snapshot, todayStr).items.length
}

/** 主頁「收件匣預覽」要列的卡（同清單順序） */
export function inboxActiveShapeIds(snapshot: TLEditorSnapshot | null, todayStr: string): string[] {
    return buildInboxView(snapshot, todayStr).items.map(i => i.shapeId)
}

export type SnoozeOption = 'tomorrow' | 'nextMonday' | 'saturday'

/** YYYY-MM-DD 加幾天（UTC 計算，不受時區與夏令時間影響） */
export function addDays(dateStr: string, days: number): string {
    const d = new Date(`${dateStr}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + days)
    return d.toISOString().slice(0, 10)
}

/** 星期幾（0＝日）——用 UTC 算，YYYY-MM-DD 字串不受時區影響 */
function weekday(dateStr: string): number {
    return new Date(`${dateStr}T00:00:00Z`).getUTCDay()
}

/**
 * 延後到哪天。
 * - 明天
 * - 下週一：今天之後的第一個週一（今天是週一就是七天後）
 * - 週六：今天之後的第一個週六；今天就是週六時指下週六（規格）
 */
export function snoozeDate(option: SnoozeOption, todayStr: string): string {
    if (option === 'tomorrow') return addDays(todayStr, 1)
    const target = option === 'nextMonday' ? 1 : 6
    const diff = (target - weekday(todayStr) + 7) % 7 || 7
    return addDays(todayStr, diff)
}

/**
 * 新增後完全沒填的卡（離開時不留下來）。圖片、檔案一建出來就有內容，不算空。
 */
export function isBlankNewCard(props: Record<string, unknown>): boolean {
    switch (props.type) {
        case 'text': return stripHtml(String(props.text ?? '')).trim() === ''
        case 'todo': {
            const todos = (props.todos ?? []) as { text?: string }[]
            return stripHtml(String(props.text ?? '')).trim() === '' && todos.every(t => !(t.text ?? '').trim())
        }
        case 'link': return String(props.url ?? '').trim() === ''
        case 'table': {
            const rows = (props.tableData ?? []) as { cells?: { content?: string }[] }[]
            // 第一列是預設欄名，不算「填了」
            return rows.slice(1).every(r => (r.cells ?? []).every(c => !String(c.content ?? '').trim()))
        }
        case 'color': {
            const sw = (props.swatches ?? []) as { hex?: string; name?: string }[]
            return sw.length <= 1 && sw.every(s => !(s.name ?? '').trim() && (s.hex ?? '').toUpperCase() === NEW_SWATCH_HEX)
        }
        default: return false
    }
}

/** 新色票卡預設的那一格顏色（同白板的色票卡） */
export const NEW_SWATCH_HEX = '#3B82F6'

/** 比對「卡片在目標白板有沒有被改過」時不看的欄位：尺寸、編輯狀態會因為開板自動調整 */
const VOLATILE_PROPS = new Set(['w', 'h', 'state', 'preview'])

function stableProps(props: Record<string, unknown> | undefined): string {
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(props ?? {}).sort()) if (!VOLATILE_PROPS.has(k)) out[k] = (props as Record<string, unknown>)[k]
    return JSON.stringify(out)
}

export function propsFingerprint(props: Record<string, unknown> | undefined): string {
    return stableProps(props)
}

export type RestoreCheck = 'ok' | 'missing' | 'changed' | 'placed'

/**
 * 復原「移到白板」前檢查目標白板上的那張卡：
 * - missing：不在了（被刪或又被搬走）
 * - placed：已經從暫存區放上畫布
 * - changed：內容改過
 * 後兩種要先提醒使用者，不能直接拿回來覆蓋。
 */
export function checkMovedCard(current: Rec | undefined, fingerprintAtMove: string): RestoreCheck {
    if (!current) return 'missing'
    if (current.meta?.staged !== true) return 'placed'
    if (stableProps(current.props) !== fingerprintAtMove) return 'changed'
    return 'ok'
}

export type PasteKind = 'image' | 'url' | 'text' | 'none'

/** 貼上的內容要變成哪種卡 */
export function classifyPaste(hasImageFile: boolean, text: string): PasteKind {
    if (hasImageFile) return 'image'
    const t = text.trim()
    if (!t) return 'none'
    if (/^https?:\/\/\S+$/i.test(t) || /^www\.\S+\.\S+$/i.test(t)) return 'url'
    return 'text'
}

export type DropKind = 'image' | 'markdown' | 'file'

/** 拖進來的檔案要變成哪種卡 */
export function classifyDropFile(name: string, mime: string): DropKind {
    if (/\.(md|markdown|mdown)$/i.test(name)) return 'markdown'
    if (mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp)$/i.test(name)) return 'image'
    return 'file'
}
