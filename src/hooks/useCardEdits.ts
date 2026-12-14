import { useCallback } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import type { BoardRecord } from '../db'
import { saveBoard } from '../utils/boardDb'
import { setCardRawText } from '../utils/snapshotPatch'
import { emitAppEvent } from '../utils/appEvents'

export interface CardEditsSharedState {
    boards: BoardRecord[]
    setBoards: Dispatch<SetStateAction<BoardRecord[]>>
}

/**
 * 在編輯器外改任一白板上一張卡的 props.text（MCP 的 update_card，見 ADR 0010）。
 * 要寫什麼由呼叫端先算好（mcpTools.planCardUpdate）；這裡只負責寫入。
 * 同 useTodoEdits：存檔後發 update-shape-props-in-editor，該板若正開著，editor 跟上——
 * 否則它的自動存檔會用舊 text 蓋回去；也因此開著的板可以 Ctrl+Z 復原。
 * 回傳是否真的改了（白板在垃圾桶、卡不存在都回 false）。
 */
export function useCardEdits(state: CardEditsSharedState) {
    const { boards, setBoards } = state

    const handleUpdateCardText = useCallback((boardId: string, shapeId: string, text: string): boolean => {
        const board = boards.find(b => b.id === boardId && !b.deletedAt)
        if (!board?.snapshot) return false
        // text 已是最終要存的值（文字卡是 HTML、其他是純文字），原樣寫入
        const snapshot = setCardRawText(board.snapshot, shapeId, text)
        if (snapshot === board.snapshot) return false

        const updated: BoardRecord = { ...board, snapshot, updatedAt: Date.now() }
        saveBoard(updated)
        setBoards(prev => prev.map(b => b.id === boardId ? updated : b))
        emitAppEvent('update-shape-props-in-editor', { shapeId, props: { text } })
        return true
    }, [boards, setBoards])

    return { handleUpdateCardText }
}
