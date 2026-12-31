// src/useHotkeys.ts
// 全域快捷鍵管理 hook

import { useEffect } from 'react'
import type { Editor } from 'tldraw'
import { stepHistory } from '../utils/boardHistory'
import { zoomStep } from '../utils/boardZoom'

export interface HotkeyActions {
    createTextCard: () => void
    createTodoCard: () => void
    createLinkCard: () => void
    createStickyCard?: () => void
    createHeadingCard?: () => void
    createTableCard?: () => void
    openImageInput: () => void
    openSearch: () => void
    openHotkeyPanel: () => void
    openQuickSwitcher?: () => void
    /** 有選取就看選取的，沒有就看全部 */
    zoomToFit?: () => void
    onDeleteShapes?: (ids: string[]) => void
}

const isMac = typeof navigator !== 'undefined' && /Macintosh|MacIntel|MacPPC|Mac68K/.test(navigator.userAgent)
const mod = (e: KeyboardEvent) => isMac ? e.metaKey : e.ctrlKey

/** 這些 input 不是用來打字的，焦點停在上面時 Ctrl+Z 照樣復原白板 */
const NON_TEXT_INPUTS = ['checkbox', 'radio', 'button', 'submit', 'color', 'range', 'file', 'date', 'time']

/** 正在打字（輸入框、文字框、文字卡編輯器） */
function isTyping(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null
    if (el?.tagName === 'INPUT') return !NON_TEXT_INPUTS.includes((el as HTMLInputElement).type)
    return el?.tagName === 'TEXTAREA' || !!el?.isContentEditable
}

export function useHotkeys(editor: Editor | null, actions: HotkeyActions) {
    useEffect(() => {
        if (!editor) return

        const handler = (e: KeyboardEvent) => {
            const tag = (e.target as HTMLElement)?.tagName
            const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement)?.isContentEditable

            // Cmd 系列（input 也要生效）
            if (mod(e)) {
                switch (e.key) {
                    // 打字中：交給輸入框自己復原。以前一律復原白板 ⇒ 剛打的字整段不見、還跳出編輯
                    // 大寫 Z：按著 Shift 或開著 Caps Lock 時 e.key 是大寫
                    case 'z':
                    case 'Z':
                        if (isTyping(e.target)) return
                        e.preventDefault()
                        stepHistory(editor, e.shiftKey ? 'redo' : 'undo')
                        return
                    case 'y':
                    case 'Y':
                        if (isTyping(e.target)) return
                        e.preventDefault()
                        stepHistory(editor, 'redo')
                        return
                    case 'a':
                        if (!isInput) {
                            e.preventDefault()
                            editor.selectAll()
                        }
                        return
                    case 'f':
                        e.preventDefault()
                        actions.openSearch()
                        return
                    case 'p':
                        e.preventDefault()
                        actions.openQuickSwitcher?.()
                        return
                    case '/':
                        e.preventDefault()
                        actions.openHotkeyPanel()
                        return
                    case '=':
                    case '+':
                        e.preventDefault()
                        zoomStep(editor, 1)
                        return
                    case '-':
                        e.preventDefault()
                        zoomStep(editor, -1)
                        return
                    case '0':
                        e.preventDefault()
                        editor.resetZoom(editor.getViewportScreenCenter(), { animation: { duration: 200 } })
                        return
                    case 'd':
                        if (!isInput) {
                            e.preventDefault()
                            editor.duplicateShapes(editor.getSelectedShapeIds())
                        }
                        return
                    case 'Backspace':
                    case 'Delete':
                        if (!isInput) {
                            e.preventDefault()
                            const ids = editor.getSelectedShapeIds()
                            if (actions.onDeleteShapes) actions.onDeleteShapes([...ids])
                            else editor.deleteShapes(ids)
                        }
                        return
                }
                // Cmd+Shift 系列
                if (e.shiftKey) {
                    switch (e.key) {
                        case 'F':
                        case 'f':
                            e.preventDefault()
                            actions.zoomToFit?.()
                            return
                    }
                }
                return
            }

            // 以下快捷鍵在 input 內不觸發
            if (isInput) return

            switch (e.key) {
                // 工具切換
                case 'v':
                case 'V':
                    editor.setCurrentTool('select')
                    return
                case 'h':
                case 'H':
                    editor.setCurrentTool('hand')
                    return
                case 'a':
                case 'A':
                    editor.setCurrentTool('arrow')
                    return
                case 'e':
                case 'E':
                    editor.setCurrentTool('eraser')
                    return
                case 'p':
                case 'P':
                    editor.setCurrentTool('draw')
                    return

                // 新增卡片
                case 'n':
                case 'N':
                    if (e.shiftKey) actions.createHeadingCard?.()
                    else actions.createTextCard()
                    return
                case 't':
                case 'T':
                    if (e.shiftKey) actions.createTableCard?.()
                    else actions.createTodoCard()
                    return
                case 'l':
                case 'L':
                    actions.createLinkCard()
                    return
                case 'i':
                case 'I':
                    actions.openImageInput()
                    return
                case 's':
                case 'S':
                    actions.createStickyCard?.()
                    return

                // 刪除
                case 'Delete':
                case 'Backspace': {
                    const ids = editor.getSelectedShapeIds()
                    if (actions.onDeleteShapes) actions.onDeleteShapes([...ids])
                    else editor.deleteShapes(ids)
                    return
                }

                // Escape
                case 'Escape':
                    editor.setCurrentTool('select')
                    editor.deselect(...editor.getSelectedShapeIds())
                    return

                // 快捷鍵面板
                case '?':
                    actions.openHotkeyPanel()
                    return

                // 方向鍵移動選取的 shape
                case 'ArrowLeft':
                    e.preventDefault()
                    editor.nudgeShapes(editor.getSelectedShapeIds(), { x: e.shiftKey ? -10 : -1, y: 0 })
                    return
                case 'ArrowRight':
                    e.preventDefault()
                    editor.nudgeShapes(editor.getSelectedShapeIds(), { x: e.shiftKey ? 10 : 1, y: 0 })
                    return
                case 'ArrowUp':
                    e.preventDefault()
                    editor.nudgeShapes(editor.getSelectedShapeIds(), { x: 0, y: e.shiftKey ? -10 : -1 })
                    return
                case 'ArrowDown':
                    e.preventDefault()
                    editor.nudgeShapes(editor.getSelectedShapeIds(), { x: 0, y: e.shiftKey ? 10 : 1 })
                    return
            }
        }

        window.addEventListener('keydown', handler)
        return () => window.removeEventListener('keydown', handler)
    }, [editor, actions])
}

export { isMac }