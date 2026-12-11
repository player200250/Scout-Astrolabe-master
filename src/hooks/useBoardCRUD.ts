import { useCallback, useRef } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import type { TLEditorSnapshot } from 'tldraw'
import type { BoardRecord } from '../db'
import { saveBoard, generateId, uniqueName } from '../utils/boardDb'
import { showToast } from '../utils/toast'

/** useBoardCRUD 需共用的核心 board state（由 useBoardManager 傳入） */
export interface BoardCRUDSharedState {
    boards: BoardRecord[]
    setBoards: Dispatch<SetStateAction<BoardRecord[]>>
    activeBoardId: string | null
}

/**
 * 白板 metadata CRUD：存檔、建立、改名、設定狀態、排序。
 * 皆為 BoardRecord 層級操作（無 tldraw snapshot store 操作、無導航/垃圾桶副作用）。
 * 跨領域的建立白板（handleNew，含導航）仍留在 useBoardManager，共用匯出的 uniqueName。
 */
export function useBoardCRUD(state: BoardCRUDSharedState) {
    const { boards, setBoards, activeBoardId } = state

    // 最新的白板清單。handleSaveBoard 可能被「已經卸載的白板」用舊 closure 呼叫（切板時補存），
    // 那份 closure 裡的 boards 是舊的；ref 物件不變，所以舊 closure 也讀得到最新值。
    const boardsRef = useRef(boards)
    boardsRef.current = boards

    // thumbnail 傳 undefined＝保留現有縮圖（用於高頻存檔時不重產昂貴的整板 PNG）；
    // 傳 string/null＝明確覆蓋。
    // boardId：寫進哪一塊板。白板卸載時補存，那一刻 activeBoardId 已換成下一塊，所以由呼叫端明講；
    // 沒給才退回 activeBoardId（相容舊呼叫）。
    const handleSaveBoard = useCallback((snapshot: TLEditorSnapshot, thumbnail?: string | null, boardId?: string) => {
        const targetId = boardId ?? activeBoardId
        if (!targetId) return
        // 只寫「目前還活著」的板：剛被刪掉（不在清單或已進垃圾桶）的板若被補存寫回，會從垃圾桶復活
        const board = boardsRef.current.find(b => b.id === targetId)
        if (!board || board.deletedAt) return
        const nextThumbnail = thumbnail === undefined ? board.thumbnail : thumbnail
        const updated = { ...board, snapshot, thumbnail: nextThumbnail, updatedAt: Date.now() }
        saveBoard(updated).catch(err => {
            console.error('[handleSaveBoard] DB 寫入失敗', err)
            showToast(`「${board.name}」存檔失敗，最近的修改可能沒有寫入。請先別關閉 App，並到資料安全中心做一次備份。`, 'error', { durationMs: null })
        })
        boardsRef.current = boardsRef.current.map(b => b.id === targetId ? updated : b)
        setBoards(prev => prev.map(b => b.id === targetId ? updated : b))
    }, [activeBoardId, setBoards])

    /** folderId：建好直接放進該資料夾（MCP 的 create_board）。分兩次呼叫 handleSetFolder 會拿到還沒有新板的 boards 而失敗 */
    const handleCreateBoard = useCallback((name: string, folderId?: string): BoardRecord => {
        const safeName = uniqueName(name, boards)
        const newBoard: BoardRecord = {
            id: generateId(), name: safeName, snapshot: null, thumbnail: null, updatedAt: Date.now(),
            ...(folderId ? { folderId } : {}),
        }
        saveBoard(newBoard)
        setBoards(prev => [...prev, newBoard])
        return newBoard
    }, [boards, setBoards])

    const handleRename = useCallback((id: string, name: string) => {
        const board = boards.find(b => b.id === id)
        if (!board) return
        const updated = { ...board, name }
        saveBoard(updated)
        setBoards(prev => prev.map(b => b.id === id ? updated : b))
    }, [boards, setBoards])

    const handleSetStatus = useCallback((boardId: string, status: 'active' | 'archived' | 'pinned') => {
        const board = boards.find(b => b.id === boardId)
        if (!board) return
        const updated = { ...board, status }
        saveBoard(updated)
        setBoards(prev => prev.map(b => b.id === boardId ? updated : b))
    }, [boards, setBoards])

    const handleReorderBoards = useCallback((activeId: string, overId: string) => {
        const sortable = boards.filter(b => !b.isHome && !b.isInbox && b.status !== 'archived' && b.status !== 'pinned')
        const oldIndex = sortable.findIndex(b => b.id === activeId)
        const newIndex = sortable.findIndex(b => b.id === overId)
        if (oldIndex === -1 || newIndex === -1) return

        const reordered = [...sortable]
        const [moved] = reordered.splice(oldIndex, 1)
        reordered.splice(newIndex, 0, moved)

        const reorderedWithOrder = reordered.map((b, i) => ({ ...b, sortOrder: i }))
        reorderedWithOrder.forEach(b => saveBoard(b))

        const sortableIds = new Set(sortable.map(b => b.id))
        const others = boards.filter(b => !sortableIds.has(b.id))
        setBoards([...others, ...reorderedWithOrder])
    }, [boards, setBoards])

    return {
        handleSaveBoard,
        handleCreateBoard,
        handleRename,
        handleSetStatus,
        handleReorderBoards,
    }
}
