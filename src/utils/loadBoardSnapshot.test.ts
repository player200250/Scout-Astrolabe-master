// @vitest-environment jsdom
// src/utils/loadBoardSnapshot.test.ts — 開板 → Ctrl+Z 不能把白板清空
import { describe, it, expect, beforeAll } from 'vitest'
import { Editor, createTLStore, defaultShapeUtils, defaultBindingUtils, defaultTools, getSnapshot } from 'tldraw'
import { loadBoardSnapshot } from './loadBoardSnapshot'

beforeAll(() => {
    window.matchMedia ??= ((q: string) => ({
        matches: false, media: q, onchange: null,
        addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
})

const newEditor = () => {
    const store = createTLStore({ shapeUtils: defaultShapeUtils, bindingUtils: defaultBindingUtils })
    return new Editor({
        store, shapeUtils: defaultShapeUtils, bindingUtils: defaultBindingUtils, tools: defaultTools,
        getContainer: () => document.body,
    })
}

describe('loadBoardSnapshot', () => {
    it('開板 → undo → 卡片數不變', () => {
        const src = newEditor()
        src.createShapes([0, 1, 2, 3].map(i => ({ type: 'geo' as const, x: i * 200, y: 0 })))
        const snap = getSnapshot(src.store)
        src.dispose()

        const editor = newEditor()
        loadBoardSnapshot(editor, snap)
        expect(editor.getCurrentPageShapes()).toHaveLength(4)
        editor.undo()
        expect(editor.getCurrentPageShapes()).toHaveLength(4)
        editor.dispose()
    })
})
