// src/utils/stagingEditor.ts
//
// 暫存區對 tldraw editor 的兩個動作（純資料的部分在 staging.ts）。
// 拆出元件之外，才能拿真的 tldraw Editor 在 vitest 裡測「放上白板」與 Ctrl+Z。
import type { Editor, TLShapeId } from 'tldraw'
import { isStaged, UNSTAGE_META } from './staging'

/**
 * 放上白板：staged 設成 false、擺到指定位置（左上角，頁面座標）、選取它。
 * 前面先 markHistoryStoppingPoint，Ctrl+Z 一步就回到暫存區。不是暫存卡就不動，回 false。
 */
export function placeStagedShape(editor: Editor, id: TLShapeId, topLeft: { x: number; y: number }): boolean {
    const shape = editor.getShape(id)
    if (!shape || !isStaged(shape)) return false
    editor.markHistoryStoppingPoint('place-staged-card')
    editor.updateShape({ id, type: shape.type, x: topLeft.x, y: topLeft.y, meta: UNSTAGE_META })
    // 暫存卡保留原本的圖層順序，常在別張卡底下 ⇒ 拉到最上層，不然看起來像沒放上去
    editor.bringToFront([id])
    editor.select(id)
    // 收尾再標一次：不然接著刪別張卡再 Ctrl+Z，會連「放上白板」一起復原
    editor.markHistoryStoppingPoint('place-staged-card-done')
    return true
}

/**
 * 暫存卡不能被選到。tldraw 的全選（Ctrl+A）會把隱藏的 shape 一起選進去，
 * 接著按 Delete 就把暫存卡刪了——所以任何選取變動都先把暫存卡濾掉。回傳解除註冊的函式。
 */
export function guardStagedSelection(editor: Editor): () => void {
    return editor.sideEffects.registerBeforeChangeHandler('instance_page_state', (_prev, next) => {
        const ids = next.selectedShapeIds.filter(id => !isStaged(editor.getShape(id)))
        return ids.length === next.selectedShapeIds.length ? next : { ...next, selectedShapeIds: ids }
    })
}
