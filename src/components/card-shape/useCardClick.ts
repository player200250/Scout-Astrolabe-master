// src/components/card-shape/useCardClick.ts
//
// 表格格子、色票這種「卡片裡可以點的東西」：卡片已選取時，點一下＝編輯，按住拖＝照樣拖動卡片。
// 原本在 pointerdown 就攔下來編輯，害選取後拖不動，按右鍵也會跳進編輯（2026-12-31）。
// 改成 pointerdown 不攔、讓 tldraw 照常處理，放開時沒移動才算點。
// 用 window 的 capture：tldraw 按下時會把指標鎖到畫布上，元素自己收不到 pointerup／click。

import { useCallback, useEffect, useRef } from 'react'
import type { Editor, TLShapeId } from 'tldraw'

/** 移動超過這個距離（px）算拖動 */
const DRAG_DISTANCE = 4

/** always：收件匣詳情沒有「選取卡片」這回事，點了就算 */
export function useCardClick(editor: Editor, shapeId: TLShapeId, always = false) {
    const cancelRef = useRef<() => void>(() => {})
    useEffect(() => () => cancelRef.current(), [])

    return useCallback((e: React.PointerEvent, onClick: () => void) => {
        if (e.button !== 0) return
        if (!always && !editor.getSelectedShapeIds().includes(shapeId)) return // 第一下只是選取卡片
        cancelRef.current()
        const { clientX, clientY, pointerId } = e
        const up = (ev: PointerEvent) => {
            if (ev.pointerId !== pointerId) return
            cancelRef.current()
            if (ev.type === 'pointercancel') return
            if (Math.hypot(ev.clientX - clientX, ev.clientY - clientY) > DRAG_DISTANCE) return
            setTimeout(onClick, 0) // 等 tldraw 處理完這次放開，才不會被它搶走焦點
        }
        window.addEventListener('pointerup', up, true)
        window.addEventListener('pointercancel', up, true)
        cancelRef.current = () => {
            window.removeEventListener('pointerup', up, true)
            window.removeEventListener('pointercancel', up, true)
            cancelRef.current = () => {}
        }
    }, [editor, shapeId, always])
}
