// src/utils/stagingEditor.ts
//
// 暫存區對 tldraw editor 的兩個動作（純資料的部分在 staging.ts）。
// 拆出元件之外，才能拿真的 tldraw Editor 在 vitest 裡測「放上白板」與 Ctrl+Z。
import type { Editor, JsonObject, TLShapeId } from 'tldraw'
import { isStaged, stageMeta, UNSTAGE_META } from './staging'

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
 * 收回暫存區（放上白板的反向）：畫布上的卡重新標成暫存、從畫布消失，排在暫存區最上面。
 * 來源沿用原本的 stagedFrom（從收件匣送來的就還是寫收件匣）；本來就在這塊板上的寫 fallbackFrom。
 * 前後各標一次停止點，Ctrl+Z 一步就整批回到畫布。回傳實際收回幾張。
 */
export function unstageToStaging(editor: Editor, ids: TLShapeId[], fallbackFrom: string, now: number): number {
    const shapes = ids.map(id => editor.getShape(id)).filter(s => s && !isStaged(s)) as NonNullable<ReturnType<Editor['getShape']>>[]
    if (!shapes.length) return 0
    editor.markHistoryStoppingPoint('restage-cards')
    editor.selectNone()
    editor.updateShapes(shapes.map(s => ({
        id: s.id, type: s.type,
        meta: stageMeta(s.meta, String(s.meta?.stagedFrom || fallbackFrom), now) as JsonObject,
    })))
    editor.markHistoryStoppingPoint('restage-cards-done')
    return shapes.length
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
