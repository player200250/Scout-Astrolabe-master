// @vitest-environment jsdom
// src/utils/stagingEditor.test.ts — 用真的 tldraw Editor 驗暫存區：隱藏、選不到、放上白板、Ctrl+Z
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { Editor, createTLStore, defaultShapeUtils, defaultBindingUtils, defaultTools, createShapeId } from 'tldraw'
import type { TLShapeId } from 'tldraw'
import { stagedVisibility, stageMeta, isStaged } from './staging'
import { placeStagedShape, guardStagedSelection, unstageToStaging } from './stagingEditor'

let editor: Editor
let unguard: () => void
const staged = createShapeId('staged')
const normal = createShapeId('normal')

beforeEach(() => {
    // jsdom 沒有 matchMedia，tldraw 的使用者偏好（深色模式偵測）要用
    window.matchMedia ??= ((q: string) => ({
        matches: false, media: q, onchange: null,
        addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
    const store = createTLStore({ shapeUtils: defaultShapeUtils, bindingUtils: defaultBindingUtils })
    editor = new Editor({
        store, shapeUtils: defaultShapeUtils, bindingUtils: defaultBindingUtils, tools: defaultTools,
        getContainer: () => document.body,
        getShapeVisibility: stagedVisibility,
    })
    editor.createShapes([
        { id: staged, type: 'geo', x: 0, y: 0, meta: stageMeta({}, '收件匣', 1) as never },
        { id: normal, type: 'geo', x: 500, y: 0 },
    ])
    editor.clearHistory()
    unguard = guardStagedSelection(editor)
})

afterEach(() => {
    unguard()
    editor.dispose()
})

describe('暫存卡在畫布上', () => {
    it('getShapeVisibility：暫存卡隱藏，一般卡照常', () => {
        expect(editor.isShapeHidden(staged)).toBe(true)
        expect(editor.isShapeHidden(normal)).toBe(false)
    })

    it('全選選不到暫存卡（避免 Ctrl+A → Delete 刪掉它）', () => {
        editor.selectAll()
        expect(editor.getSelectedShapeIds()).toEqual([normal])
        editor.select(staged)
        expect(editor.getSelectedShapeIds()).toEqual([])
    })

    it('Ctrl+A → Delete 之後暫存卡還在', () => {
        editor.selectAll()
        editor.deleteShapes(editor.getSelectedShapeIds())
        expect(editor.getShape(staged)).toBeDefined()
        expect(editor.getShape(normal)).toBeUndefined()
    })
})

describe('placeStagedShape', () => {
    it('放上白板：清掉 staged、搬到指定位置、看得到、被選取', () => {
        expect(placeStagedShape(editor, staged, { x: 120, y: 80 })).toBe(true)
        const s = editor.getShape(staged)!
        expect(isStaged(s)).toBe(false)
        expect([s.x, s.y]).toEqual([120, 80])
        expect(editor.isShapeHidden(staged)).toBe(false)
        expect(editor.getSelectedShapeIds()).toEqual([staged])
    })

    it('Ctrl+Z 一步就回到暫存區（又藏起來、位置還原）', () => {
        placeStagedShape(editor, staged, { x: 120, y: 80 })
        editor.undo()
        const s = editor.getShape(staged)!
        expect(isStaged(s)).toBe(true)
        expect([s.x, s.y]).toEqual([0, 0])
        expect(editor.isShapeHidden(staged)).toBe(true)
    })

    it('放上來就在最上層（不會被既有卡蓋住）', () => {
        placeStagedShape(editor, staged, { x: 500, y: 0 })
        const order = editor.getCurrentPageShapesSorted().map(s => s.id)
        expect(order[order.length - 1]).toBe(staged)
    })

    it('放上之後刪別張卡，Ctrl+Z 只復原刪除，不會連放上一起退', () => {
        placeStagedShape(editor, staged, { x: 120, y: 80 })
        // 故意不自己標停止點：有些操作（例如程式改卡）不會標，靠放上白板收尾那一個隔開
        editor.deleteShapes([normal])
        editor.undo()
        expect(editor.getShape(normal)).toBeDefined()
        expect(isStaged(editor.getShape(staged)!)).toBe(false)
    })

    it('一般卡不動、回 false', () => {
        expect(placeStagedShape(editor, normal, { x: 1, y: 1 })).toBe(false)
        expect(placeStagedShape(editor, createShapeId('nope') as TLShapeId, { x: 1, y: 1 })).toBe(false)
        expect(editor.getShape(normal)!.x).toBe(500)
    })
})

describe('收回暫存區', () => {
    it('畫布上的卡標回暫存、取消選取；Ctrl+Z 一步回到畫布', () => {
        editor.select(normal)
        expect(unstageToStaging(editor, [normal], '作品集', 99)).toBe(1)
        const s = editor.getShape(normal)!
        expect(isStaged(s)).toBe(true)
        expect(s.meta).toMatchObject({ stagedAt: 99, stagedFrom: '作品集' })
        expect(editor.getSelectedShapeIds()).toEqual([])
        editor.undo()
        expect(isStaged(editor.getShape(normal))).toBe(false)
    })

    it('放上白板再收回：沿用原本的來源', () => {
        placeStagedShape(editor, staged, { x: 10, y: 10 })
        unstageToStaging(editor, [staged], '作品集', 99)
        expect(editor.getShape(staged)!.meta).toMatchObject({ staged: true, stagedFrom: '收件匣', stagedAt: 99 })
    })

    it('多張一起收回；已在暫存的不算', () => {
        placeStagedShape(editor, staged, { x: 10, y: 10 })
        const other = createShapeId('other')
        editor.createShapes([{ id: other, type: 'geo', x: 900, y: 0 }])
        expect(unstageToStaging(editor, [staged, normal, other], '板', 5)).toBe(3)
        expect(unstageToStaging(editor, [staged], '板', 6)).toBe(0)
        editor.undo()
        expect([staged, normal, other].map(id => isStaged(editor.getShape(id)))).toEqual([false, false, false])
    })
})
