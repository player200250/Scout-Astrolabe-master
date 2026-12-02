// src/utils/staging.ts
//
// 白板「暫存區」：收件匣（或任一白板）送過來、還沒排上畫布的卡片。
//
// 不另開資料表、也不加 BoardRecord 欄位：暫存卡就是該白板 snapshot 裡的一般 shape，
// 只是 meta.staged = true。畫布用 getShapeVisibility 把它藏起來，左側暫存區面板列出它。
// 這樣同步、備份、搜尋、MCP、任務中心都不用改（它們本來就讀 snapshot 裡的所有卡）。
//
// 本檔是純函式，不碰 React／tldraw 執行期，才能直接在 vitest 測。

import type { TLEditorSnapshot } from 'tldraw'
import { getSnapshotStore } from './snapshot'

export interface StagedMeta {
    staged: true
    /** 送進暫存區的時間（ms），面板依此新到舊排 */
    stagedAt: number
    /** 從哪塊白板送來的（顯示用，存名字不存 id：來源板之後被刪也看得懂） */
    stagedFrom: string
}

type WithMeta = { meta?: Record<string, unknown> | null }

export function isStaged(shape: WithMeta | null | undefined): boolean {
    return shape?.meta?.staged === true
}

/** 加上暫存標記（保留原有 meta，例如 createdAt／updatedAt） */
export function stageMeta(meta: Record<string, unknown> | null | undefined, from: string, at: number): Record<string, unknown> {
    return { ...(meta ?? {}), staged: true, stagedAt: at, stagedFrom: from }
}

/**
 * 放上白板時要套的 meta 變更。用 staged:false 而不是把欄位刪掉：tldraw 的 updateShape
 * 對 meta 是「合併」（只能加或改鍵，刪不掉），所以只能把它設成 false。isStaged 只認 === true。
 */
export const UNSTAGE_META = { staged: false } as const

/** 一塊白板 snapshot 裡有幾張暫存卡（側邊欄「暫存 N」） */
export function countStaged(snapshot: TLEditorSnapshot | null): number {
    if (!snapshot) return 0
    let n = 0
    for (const rec of Object.values(getSnapshotStore(snapshot))) {
        if (rec.typeName === 'shape' && isStaged(rec as WithMeta)) n++
    }
    return n
}

/** tldraw 的 getShapeVisibility：暫存卡藏起來，其餘照舊（交給父層決定） */
export function stagedVisibility(shape: WithMeta): 'hidden' | 'inherit' {
    return isStaged(shape) ? 'hidden' : 'inherit'
}

export const CARD_TYPE_LABEL: Record<string, string> = {
    text: '文字', todo: '待辦', link: '連結', image: '圖片', board: '白板卡', journal: '日誌',
    heading: '標題', sticky: '便利貼', table: '表格', color: '顏色', file: '檔案',
}

/** 暫存區卡片上顯示的一行標題（純文字、最多 80 字） */
export function stagedTitle(props: Record<string, unknown>): string {
    const plain = (v: unknown) => String(v ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
    let t = ''
    if (props.type === 'todo') {
        t = plain(props.text)
        const todos = Array.isArray(props.todos) ? props.todos as { text?: unknown }[] : []
        if (!t) t = todos.map(x => plain(x?.text)).filter(Boolean).join('、')
    } else if (props.type === 'link') {
        t = plain(props.title) || plain(props.url)
    } else if (props.type === 'image') {
        t = '圖片'
    } else {
        t = plain(props.text)
    }
    if (!t) t = `（空白${CARD_TYPE_LABEL[String(props.type)] ?? ''}卡）`
    return t.length > 80 ? `${t.slice(0, 80)}…` : t
}

/** 「3 分鐘前」這類相對時間 */
export function relativeTime(at: number, now: number): string {
    const s = Math.max(0, Math.round((now - at) / 1000))
    if (s < 60) return '剛剛'
    const m = Math.round(s / 60)
    if (m < 60) return `${m} 分鐘前`
    const h = Math.round(m / 60)
    if (h < 24) return `${h} 小時前`
    const d = Math.round(h / 24)
    return `${d} 天前`
}

export interface Rect { x: number; y: number; w: number; h: number }

const overlaps = (a: Rect, b: Rect, gap: number) =>
    a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y

const inside = (r: Rect, box: Rect) => r.x >= box.x && r.y >= box.y && r.x + r.w <= box.x + box.w && r.y + r.h <= box.y + box.h

/**
 * 「放上白板」的落點：以 (cx, cy) 為中心放一張 w×h 的卡，撞到既有卡就往外找最近的空位。
 * 給了 within（目前看得到的畫布範圍）就優先找整張都落在裡面的位置——否則卡片會被放到
 * 側邊欄或暫存區底下，使用者按了卻看不到；裡面真的沒空位才放到外面。
 * 候選點是半張卡間距的格子，依離中心的距離由近到遠試。回傳左上角；全滿（極少見）就放回中心。
 */
export function findFreeSpot(
    occupied: Rect[], w: number, h: number, cx: number, cy: number,
    opts: { within?: Rect; gap?: number; reach?: number } = {},
): { x: number; y: number } {
    const { within, gap = 24, reach = 24 } = opts
    const stepX = (w + gap) / 2, stepY = (h + gap) / 2
    const cands: Rect[] = []
    for (let ix = -reach; ix <= reach; ix++) {
        for (let iy = -reach; iy <= reach; iy++) {
            cands.push({ x: cx - w / 2 + ix * stepX, y: cy - h / 2 + iy * stepY, w, h })
        }
    }
    const dist = (r: Rect) => (r.x + w / 2 - cx) ** 2 + (r.y + h / 2 - cy) ** 2
    cands.sort((a, b) => dist(a) - dist(b))
    const free = (r: Rect) => !occupied.some(o => overlaps(r, o, gap))
    const hit = (within && cands.find(r => inside(r, within) && free(r))) || cands.find(free)
    return hit ? { x: hit.x, y: hit.y } : { x: cx - w / 2, y: cy - h / 2 }
}

/** 側邊欄每次重繪都要算每塊板的暫存數；snapshot 是不可變物件（改了就換新的），用 WeakMap 記住算過的 */
const stagedCountCache = new WeakMap<object, number>()
export function countStagedCached(snapshot: TLEditorSnapshot | null): number {
    if (!snapshot) return 0
    let n = stagedCountCache.get(snapshot)
    if (n === undefined) { n = countStaged(snapshot); stagedCountCache.set(snapshot, n) }
    return n
}

/** 暫存區面板寬度（展開／收合）與收合狀態的 localStorage 鍵 */
export const STAGING_WIDTH = 272
export const STAGING_COLLAPSED_WIDTH = 44
export const STAGING_COLLAPSED_KEY = 'staging-collapsed'
