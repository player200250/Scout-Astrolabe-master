// src/utils/staging.test.ts — 白板暫存區的純函式
import { describe, it, expect } from 'vitest'
import type { TLEditorSnapshot } from 'tldraw'
import { isStaged, stageMeta, UNSTAGE_META, countStaged, countStagedCached, stagedVisibility, stagedTitle, relativeTime, findFreeSpot } from './staging'
import type { Rect } from './staging'

function snap(metas: (Record<string, unknown> | undefined)[]): TLEditorSnapshot {
    const store: Record<string, unknown> = { 'page:page': { typeName: 'page', id: 'page:page' } }
    metas.forEach((meta, i) => { store[`shape:${i}`] = { typeName: 'shape', id: `shape:${i}`, type: 'card', meta, props: {} } })
    return { document: { store, schema: {} }, session: {} } as unknown as TLEditorSnapshot
}

describe('暫存標記', () => {
    it('stageMeta 加上標記、保留原 meta', () => {
        expect(stageMeta({ createdAt: 1 }, '收件匣', 99)).toEqual({ createdAt: 1, staged: true, stagedAt: 99, stagedFrom: '收件匣' })
        expect(isStaged({ meta: stageMeta(undefined, 'x', 1) })).toBe(true)
    })

    it('只認 staged === true；放上白板後（staged:false）就不算', () => {
        const placed = { ...stageMeta({}, 'x', 1), ...UNSTAGE_META } // tldraw 的 updateShape 對 meta 是合併
        expect(isStaged({ meta: placed })).toBe(false)
        expect(isStaged({ meta: {} })).toBe(false)
        expect(isStaged({ meta: null })).toBe(false)
        expect(isStaged(undefined)).toBe(false)
    })

    it('getShapeVisibility：暫存卡 hidden，其他 inherit（不改變）', () => {
        expect(stagedVisibility({ meta: { staged: true } })).toBe('hidden')
        expect(stagedVisibility({ meta: { staged: false } })).toBe('inherit')
        expect(stagedVisibility({ meta: {} })).toBe('inherit')
    })

    it('countStaged 數 snapshot 裡的暫存卡；快取版結果相同', () => {
        const s = snap([{ staged: true }, { staged: false }, undefined, { staged: true }])
        expect(countStaged(s)).toBe(2)
        expect(countStagedCached(s)).toBe(2)
        expect(countStagedCached(s)).toBe(2)
        expect(countStaged(null)).toBe(0)
    })
})

describe('stagedTitle', () => {
    it('文字卡去 HTML、待辦卡用標題或項目、連結卡用標題', () => {
        expect(stagedTitle({ type: 'text', text: '<p>第一段</p><p>第二段&nbsp;</p>' })).toBe('第一段 第二段')
        expect(stagedTitle({ type: 'todo', text: '', todos: [{ text: '線稿' }, { text: '上色' }] })).toBe('線稿、上色')
        expect(stagedTitle({ type: 'todo', text: '主線', todos: [{ text: '線稿' }] })).toBe('主線')
        expect(stagedTitle({ type: 'link', title: '', url: 'https://x.com' })).toBe('https://x.com')
        expect(stagedTitle({ type: 'text', text: '' })).toBe('（空白文字卡）')
    })
    it('超過 80 字截斷', () => {
        expect(stagedTitle({ type: 'text', text: '字'.repeat(100) })).toHaveLength(81)
    })
})

describe('relativeTime', () => {
    const now = 1_000_000_000
    it('剛剛／分鐘／小時／天', () => {
        expect(relativeTime(now - 10_000, now)).toBe('剛剛')
        expect(relativeTime(now - 5 * 60_000, now)).toBe('5 分鐘前')
        expect(relativeTime(now - 3 * 3600_000, now)).toBe('3 小時前')
        expect(relativeTime(now - 2 * 86400_000, now)).toBe('2 天前')
    })
})

describe('findFreeSpot', () => {
    const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

    it('中心是空的就放中心', () => {
        expect(findFreeSpot([], 200, 100, 500, 300)).toEqual({ x: 400, y: 250 })
    })

    it('給了 within：優先找整張落在可視範圍內的空位（不放到側邊欄底下）', () => {
        const view: Rect = { x: 0, y: 0, w: 1000, h: 600 }
        // 中間一張大卡擋住中心，右邊已經出界；左邊有空位
        const occupied: Rect[] = [{ x: 300, y: 100, w: 500, h: 400 }]
        const p = findFreeSpot(occupied, 240, 180, 550, 300, { within: view })
        const r = { x: p.x, y: p.y, w: 240, h: 180 }
        expect(r.x >= 0 && r.y >= 0 && r.x + r.w <= 1000 && r.y + r.h <= 600).toBe(true)
        expect(occupied.some(o => overlap(r, o))).toBe(false)
    })

    it('可視範圍內全滿：退而求其次放到外面，但仍不重疊', () => {
        const view: Rect = { x: 0, y: 0, w: 300, h: 200 }
        const occupied: Rect[] = [{ x: 0, y: 0, w: 300, h: 200 }]
        const p = findFreeSpot(occupied, 100, 100, 150, 100, { within: view })
        expect(overlap({ x: p.x, y: p.y, w: 100, h: 100 }, occupied[0])).toBe(false)
    })

    it('中心被佔就往外找，且不和任何卡重疊', () => {
        const occupied: Rect[] = [{ x: 350, y: 200, w: 300, h: 200 }, { x: 680, y: 200, w: 240, h: 180 }]
        const p = findFreeSpot(occupied, 200, 100, 500, 300)
        const r = { x: p.x, y: p.y, w: 200, h: 100 }
        expect(occupied.some(o => overlap(r, o))).toBe(false)
    })
})
