// src/utils/boardZoom.ts
//
// 白板縮放：小步放大縮小、「看全部」避開暫存區與工具列（2026-12-31）。
// 不用 tldraw 的 zoomIn／zoomToFit：前者一次跳兩倍，後者不知道左邊有暫存區、下面有工具列，卡片會被蓋住。

import type { Editor, TLShapeId } from 'tldraw'
import { isStaged } from './staging'

/** 手動縮小（按鈕、按鍵、滾輪）最多到這裡：再小就看不到字（使用者 2026-12-31 要求） */
export const MIN_ZOOM = 0.5
/** 「看全部」可以比 MIN_ZOOM 小，不然大白板放不下 */
const FIT_MIN_ZOOM = 0.05

export const ZOOM_STEPS = [MIN_ZOOM, 0.75, 1, 1.25, 1.5, 2, 3, 4, 8]

/** 往上或往下的下一階；停在兩階中間（滾輪縮放過）時走到最近的那一階 */
export function nextZoom(current: number, dir: 1 | -1): number {
    const eps = 0.005 // 顯示同樣是 100% 就當成已經在 100%
    if (dir > 0) return ZOOM_STEPS.find(z => z > current + eps) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]
    // 「看全部」後可能已經比下限小：維持原樣，不能按縮小反而變大
    return [...ZOOM_STEPS].reverse().find(z => z < current - eps) ?? Math.min(current, MIN_ZOOM)
}

export interface Insets { left: number; top: number; right: number; bottom: number }
interface Box { x: number; y: number; w: number; h: number }

/** 四邊被介面蓋住的寬度：上＝匯出按鈕，下＝工具列與縮放按鈕；左邊另外加暫存區 */
const BASE_INSETS: Insets = { left: 24, top: 56, right: 24, bottom: 132 }

export const boardInsets = (stagingWidth: number): Insets => ({ ...BASE_INSETS, left: BASE_INSETS.left + stagingWidth })

/** 讓 bounds 剛好放進沒被蓋住的範圍並置中，最大 100% */
export function fitCamera(bounds: Box, viewport: { w: number; h: number }, insets: Insets): { x: number; y: number; z: number } {
    const w = Math.max(80, viewport.w - insets.left - insets.right)
    const h = Math.max(80, viewport.h - insets.top - insets.bottom)
    const z = Math.min(1, Math.max(FIT_MIN_ZOOM, Math.min(w / Math.max(1, bounds.w), h / Math.max(1, bounds.h))))
    return {
        x: (insets.left + (w - bounds.w * z) / 2) / z - bounds.x,
        y: (insets.top + (h - bounds.h * z) / 2) / z - bounds.y,
        z,
    }
}

/**
 * 設定滾輪／觸控縮放的下限。平常 50%；「看全部」或舊白板存的比例已經更小時，下限跟著降到那裡
 * （否則 tldraw 一移動畫面就會強制拉回 50%），之後只能放大，回到 50% 以上就恢復。
 */
export function limitZoom(editor: Editor, zoom: number): void {
    const min = Math.min(MIN_ZOOM, zoom)
    if (editor.getCameraOptions().zoomSteps[0] === min) return
    editor.setCameraOptions({ zoomSteps: [...new Set([min, ...ZOOM_STEPS])] })
}

/** 以畫面中央為準放大／縮小一階 */
export function zoomStep(editor: Editor, dir: 1 | -1): void {
    const { x, y, z } = editor.getCamera()
    const p = editor.getViewportScreenCenter()
    const next = nextZoom(z, dir)
    editor.setCamera({ x: x + p.x / next - p.x / z, y: y + p.y / next - p.y / z, z: next }, { animation: { duration: 150 } })
}

/** 看全部；給 ids 就只看那幾張。暫存區裡的卡不在畫布上，不算 */
export function zoomToCards(editor: Editor, stagingWidth: number, ids?: TLShapeId[]): void {
    const boxes = (ids ?? [...editor.getCurrentPageShapeIds()])
        .filter(id => !isStaged(editor.getShape(id)))
        .flatMap(id => editor.getShapePageBounds(id) ?? [])
    if (boxes.length === 0) return
    const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y))
    const bounds = { x, y, w: Math.max(...boxes.map(b => b.x + b.w)) - x, h: Math.max(...boxes.map(b => b.y + b.h)) - y }
    const camera = fitCamera(bounds, editor.getViewportScreenBounds(), boardInsets(stagingWidth))
    limitZoom(editor, Math.min(camera.z, editor.getCamera().z))
    editor.setCamera(camera, { animation: { duration: 300 } })
}
