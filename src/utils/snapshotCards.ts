import type { TLEditorSnapshot } from 'tldraw'
import type { TLSnapshotStore } from './snapshot'
import { toMutableSnapshot, toTLEditorSnapshot } from './snapshot'

/**
 * tldraw snapshot store 的卡片附加樣板。
 * 原本散在 useBoardManager 的 4 個 handler（saveJournal / addCardToInbox /
 * moveCardToBoard / softDeleteWithInboxMove）裡逐字重複，抽成純函式以消重複。
 */

/**
 * 確保 store 內有 document:document 與一筆 page 記錄，回傳 pageId。
 * 會 mutate 傳入的 store（與原行為一致）。
 */
export function ensurePageScaffold(store: TLSnapshotStore): string {
    if (!store['document:document']) {
        store['document:document'] = { typeName: 'document', id: 'document:document', gridSize: 10, name: '', meta: {} }
    }
    const pageRecord = Object.values(store).find(r => r.typeName === 'page')
    const pageId = pageRecord?.id ?? 'page:page'
    if (!store[pageId]) {
        store[pageId] = { typeName: 'page', id: pageId, name: '', index: 'a1', meta: {} }
    }
    return pageId
}

/**
 * 新卡片附加時的 X 座標：最右側 shape 的右緣 +40；無 shape 時為 100。
 */
export function nextAppendX(store: TLSnapshotStore): number {
    const existingShapes = Object.values(store).filter(r => r.typeName === 'shape')
    return existingShapes.length > 0
        ? Math.max(...existingShapes.map(s => (s.x ?? 0) + (s.props?.w ?? 240))) + 40
        : 100
}

/**
 * 目前最大的 shape fractional index 基底（不含結尾 'V'）；無 shape 時為 'a0'。
 * 呼叫端自行 `+ 'V'` 取得新 index，以保與原邏輯逐字一致。
 */
export function lastShapeIndex(store: TLSnapshotStore): string {
    const existingIndices = Object.values(store)
        .filter(r => r.typeName === 'shape')
        .map(r => r.index)
        .filter((idx): idx is string => idx !== undefined)
        .sort()
    return existingIndices[existingIndices.length - 1] ?? 'a0'
}

/** 網格排列預設：卡片尺寸與格距（與新建卡片預設 240×180 一致） */
const DEFAULT_CARD_W = 240
const DEFAULT_CARD_H = 180
const GRID_GAP = 40

export interface CardDims { w: number; h: number }
export interface GridPos { x: number; y: number }

/**
 * 將一批卡片以近正方形網格排列（欄數 = ceil(√n)），回傳每張的左上座標。
 * 以 (startX, startY) 為整批左上錨點；欄步/列步取批次中最大卡片尺寸 + gap，確保不重疊。
 * 取代原本「y 固定、x 逐張右移」的長龍排列（D6，批次搬卡）。
 */
export function gridLayout(cards: CardDims[], startX: number, startY: number, gap = GRID_GAP): GridPos[] {
    const n = cards.length
    if (n === 0) return []
    const cols = Math.ceil(Math.sqrt(n))
    const colStep = Math.max(...cards.map(c => c.w)) + gap
    const rowStep = Math.max(...cards.map(c => c.h)) + gap
    return cards.map((_, i) => ({
        x: startX + (i % cols) * colStep,
        y: startY + Math.floor(i / cols) * rowStep,
    }))
}

/**
 * 收件匣單張快速捕捉卡的下一個網格槽位：固定 cols 欄、錨點 (startX, startY)、格距 cellW×cellH，
 * 由左到右、由上到下找**第一個不和任何現有 shape 重疊**的格子（D6，快速捕捉）。
 *
 * 原本用「shape 數量」直接算第幾格：卡被拖走、刪掉或手動排過之後，算出來的格子常常正好壓在
 * 別張卡上（桌面版驗收 v1.11.0 時回報）。現在照實際位置判斷。
 * - 只看頁面上的 shape（框架裡的子 shape 座標是相對框架，框架本身已涵蓋）；暫存區的卡（meta.staged）看不見，不算。
 * - newW／newH＝新卡尺寸（待辦卡比較矮）；前 maxSlots 格都滿了就放到所有內容的最下方。
 */
export function nextGridSlot(
    store: TLSnapshotStore,
    newW = DEFAULT_CARD_W,
    newH = DEFAULT_CARD_H,
    cols = 5,
    cellW = DEFAULT_CARD_W + GRID_GAP,
    cellH = DEFAULT_CARD_H + GRID_GAP,
    startX = 100,
    startY = 100,
    maxSlots = 500,
): GridPos {
    const rects = Object.values(store)
        .filter(r => r.typeName === 'shape'
            && (typeof r.parentId !== 'string' || r.parentId.startsWith('page:'))
            && r.meta?.staged !== true)
        .map(r => ({
            x: r.x ?? 0, y: r.y ?? 0,
            w: typeof r.props?.w === 'number' ? r.props.w : DEFAULT_CARD_W,
            h: typeof r.props?.h === 'number' ? r.props.h : DEFAULT_CARD_H,
        }))
    const overlaps = (x: number, y: number) =>
        rects.some(r => x < r.x + r.w && x + newW > r.x && y < r.y + r.h && y + newH > r.y)
    for (let i = 0; i < maxSlots; i++) {
        const x = startX + (i % cols) * cellW
        const y = startY + Math.floor(i / cols) * cellH
        if (!overlaps(x, y)) return { x, y }
    }
    const bottom = Math.max(...rects.map(r => r.y + r.h))
    return { x: startX, y: bottom + GRID_GAP }
}

/**
 * 把垃圾桶裡存的整筆 shape 放回 snapshot（MCP 的 restore_card）。回新 snapshot，不改傳入的。
 * 原本的父層（頁面、框架）已經不在的話改掛到頁面上，免得 tldraw 載入時因找不到父層而丟掉它。
 */
export function insertRestoredShape(snapshot: TLEditorSnapshot | null, shapeData: unknown): TLEditorSnapshot | null {
    const shape = shapeData as { id?: unknown; typeName?: unknown; parentId?: unknown } | null
    if (!shape || typeof shape.id !== 'string' || shape.typeName !== 'shape') return null
    const snap = toMutableSnapshot(snapshot)
    const st = snap.document.store
    const pageId = ensurePageScaffold(st)
    const parentId = typeof shape.parentId === 'string' && st[shape.parentId] ? shape.parentId : pageId
    st[shape.id] = { ...structuredClone(shape), parentId } as TLSnapshotStore[string]
    return toTLEditorSnapshot(snap)
}
