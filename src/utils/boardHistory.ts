// src/utils/boardHistory.ts
//
// 白板的復原／重做。卡片「進入編輯、離開編輯」（props.state）也會被記進復原紀錄，
// 直接 undo 會先退回「編輯中」：游標又跑進輸入框，接下來的 Ctrl+Z 都被輸入框接走，白板就卡住了。
// 所以退到編輯中就繼續退，按一次＝整段編輯一起復原。
import type { Editor, TLShapeId } from 'tldraw'

/** 一次最多連退幾步，防萬一 */
const MAX_STEPS = 10

function editingCardIds(editor: Editor): TLShapeId[] {
    return editor.getCurrentPageShapes()
        .filter(s => (s.type as string) === 'card' && (s.props as { state?: string }).state === 'editing')
        .map(s => s.id)
}

export function stepHistory(editor: Editor, direction: 'undo' | 'redo'): void {
    const before = new Set(editingCardIds(editor))
    const reopened = () => editingCardIds(editor).filter(id => !before.has(id))
    const canStep = () => direction === 'undo' ? editor.getCanUndo() : editor.getCanRedo()
    for (let i = 0; i < MAX_STEPS; i++) {
        editor[direction]()
        if (!reopened().length || !canStep()) break
    }
    // 紀錄到底了還停在編輯中：直接關掉
    const rest = reopened()
    if (rest.length) {
        editor.run(() => editor.updateShapes(rest.map(id => ({ id, type: 'card', props: { state: 'idle' } }) as never)), { history: 'ignore' })
    }
}
