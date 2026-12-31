// @vitest-environment jsdom
// src/hooks/useHotkeys.test.tsx
//
// useHotkeys 只在 window 掛一個 keydown listener，依按鍵分派到 actions。
// 這裡不需要真的 tldraw editor——只 mock 出 handler 會用到的方法即可，
// 重點驗證 B2「新增卡片」快捷鍵的分派（含 Shift 修飾鍵的分流）與既有行為不迴歸。
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, cleanup } from '@testing-library/react'
import type { Editor } from 'tldraw'
import { useHotkeys, type HotkeyActions } from './useHotkeys'

// 最小 editor：只放 handler 會碰到的方法，避免 null 短路。
function makeEditor(): Editor {
    return {
        setCurrentTool: vi.fn(),
        getSelectedShapeIds: () => [],
        deselect: vi.fn(),
        deleteShapes: vi.fn(),
        nudgeShapes: vi.fn(),
    } as unknown as Editor
}

// 把 actions 全 mock 成 vi.fn()，方便斷言哪個被呼叫。
function makeActions(): HotkeyActions {
    return {
        createTextCard: vi.fn(),
        createTodoCard: vi.fn(),
        createLinkCard: vi.fn(),
        createStickyCard: vi.fn(),
        createHeadingCard: vi.fn(),
        createTableCard: vi.fn(),
        openImageInput: vi.fn(),
        openSearch: vi.fn(),
        openHotkeyPanel: vi.fn(),
    }
}

function press(key: string, opts: Partial<KeyboardEventInit> = {}) {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...opts }))
}

afterEach(cleanup) // 沒卸載的話，前一個測試的監聽還掛在 window 上

describe('useHotkeys — 新增卡片快捷鍵（B2）', () => {
    let actions: HotkeyActions

    beforeEach(() => {
        actions = makeActions()
        renderHook(() => useHotkeys(makeEditor(), actions))
    })

    it('N 建立文字卡片、Shift+N 建立標題卡片', () => {
        press('n')
        expect(actions.createTextCard).toHaveBeenCalledTimes(1)
        expect(actions.createHeadingCard).not.toHaveBeenCalled()

        press('N', { shiftKey: true })
        expect(actions.createHeadingCard).toHaveBeenCalledTimes(1)
        // 文字卡片不應因 Shift+N 再被觸發
        expect(actions.createTextCard).toHaveBeenCalledTimes(1)
    })

    it('T 建立待辦清單、Shift+T 建立表格卡片', () => {
        press('t')
        expect(actions.createTodoCard).toHaveBeenCalledTimes(1)
        expect(actions.createTableCard).not.toHaveBeenCalled()

        press('T', { shiftKey: true })
        expect(actions.createTableCard).toHaveBeenCalledTimes(1)
        expect(actions.createTodoCard).toHaveBeenCalledTimes(1)
    })

    it('S 建立便利貼', () => {
        press('s')
        expect(actions.createStickyCard).toHaveBeenCalledTimes(1)
    })

    it('在 input 內不觸發新增卡片快捷鍵', () => {
        const input = document.createElement('input')
        document.body.appendChild(input)
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true }))
        expect(actions.createStickyCard).not.toHaveBeenCalled()
        input.remove()
    })
})

describe('useHotkeys — 復原／重做', () => {
    const undo = vi.fn()
    const redo = vi.fn()
    /** 從某個元素送出按鍵；回傳有沒有被攔下（攔下＝輸入框自己的復原不會發生） */
    const pressOn = (el: HTMLElement, key: string, shiftKey = false) => {
        document.body.replaceChildren(el)
        const e = new KeyboardEvent('keydown', { key, ctrlKey: true, shiftKey, bubbles: true, cancelable: true })
        el.dispatchEvent(e)
        return e.defaultPrevented
    }
    const input = (type: string) => Object.assign(document.createElement('input'), { type })

    beforeEach(() => {
        undo.mockClear()
        redo.mockClear()
        renderHook(() => useHotkeys({ undo, redo, getCurrentPageShapes: () => [], getCanUndo: () => true, getCanRedo: () => true } as unknown as Editor, makeActions()))
    })

    it('打字中不碰白板，留給輸入框自己復原', () => {
        // jsdom 沒有實作 isContentEditable，自己補
        const editable = Object.defineProperty(document.createElement('div'), 'isContentEditable', { value: true })
        for (const el of [input('text'), input('url'), document.createElement('textarea'), editable]) {
            for (const key of ['z', 'y']) expect(pressOn(el, key)).toBe(false)
            expect(pressOn(el, 'Z', true)).toBe(false)
        }
        expect(undo).not.toHaveBeenCalled()
        expect(redo).not.toHaveBeenCalled()
    })

    it('沒在打字（畫布、打勾框、日期）照舊復原白板', () => {
        for (const el of [document.createElement('div'), input('checkbox'), input('date')]) {
            expect(pressOn(el, 'z')).toBe(true)
        }
        expect(undo).toHaveBeenCalledTimes(3)
    })

    it('Ctrl+Y、Ctrl+Shift+Z 重做', () => {
        pressOn(document.createElement('div'), 'y')
        pressOn(document.createElement('div'), 'Z', true)
        expect(redo).toHaveBeenCalledTimes(2)
        expect(undo).not.toHaveBeenCalled()
    })
})
