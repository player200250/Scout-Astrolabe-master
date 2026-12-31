import { useCallback } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import type { BoardRecord } from '../db'
import { saveBoard } from '../utils/boardDb'
import { getSnapshotStore } from '../utils/snapshot'
import { toggleTodo, setTodoDue, addTodoFocus, setTodoSchedule, appendTodoItem, setTodoPaused } from '../utils/snapshotPatch'
import { getTodayStr } from '../utils/date'
import { appendQuickCaptureCard } from '../utils/quickCaptureCard'
import type { TodoItemInput } from '../utils/quickCaptureCard'
import { emitAppEvent } from '../utils/appEvents'

/** useTodoEdits 需共用的核心 board state（由 useBoardManager 傳入） */
export interface TodoEditsSharedState {
    boards: BoardRecord[]
    setBoards: Dispatch<SetStateAction<BoardRecord[]>>
}

/** addFocus：番茄鐘綁這項的專注跑完了，番茄數 +1 */
export type TodoChange =
    | { checked: boolean }
    | { dueDate: string | null }
    | { addFocus: true }
    /** 排進行事曆（null＝取消） */
    | { schedule: { start: string; end: string } | null }
    /** 改到期日＋時段一次寫（任務中心拖曳）；分兩次呼叫的話第二次會用舊 boards 蓋掉第一次 */
    | { reschedule: { dueDate: string | null; schedule: { start: string; end: string } | null } }
    /** 暫緩／恢復（恢復時截止日已過會清成 null，見 todoPause.ts） */
    | { paused: boolean }

/**
 * 在編輯器外改任一白板上的一個待辦項目（Claude Code 的 MCP 工具、番茄鐘綁任務共用，見 ADR 0010）。
 * - 改 snapshot 走 snapshotPatch（與手機端同一份實作），會補 checkedAt 與卡片 meta.updatedAt。
 * - 同 useTags：存檔後發 update-shape-props-in-editor，該板若正開著，editor 跟上新 todos——
 *   否則它的自動存檔會用舊 props 蓋回去；也因此開著的板可以 Ctrl+Z 復原。
 * 回傳是否真的找到並改了（白板在垃圾桶、卡或項目不存在都回 false）。
 */
export function useTodoEdits(state: TodoEditsSharedState) {
    const { boards, setBoards } = state

    const handleEditTodo = useCallback((boardId: string, shapeId: string, todoId: string, change: TodoChange): boolean => {
        const board = boards.find(b => b.id === boardId && !b.deletedAt)
        if (!board?.snapshot) return false
        const snapshot = 'paused' in change
            ? setTodoPaused(board.snapshot, shapeId, todoId, change.paused, getTodayStr())
            : 'checked' in change
            ? toggleTodo(board.snapshot, shapeId, todoId, change.checked)
            : 'addFocus' in change
                ? addTodoFocus(board.snapshot, shapeId, todoId)
                : 'schedule' in change
                    ? setTodoSchedule(board.snapshot, shapeId, todoId, change.schedule)
                    : 'reschedule' in change
                        ? setTodoSchedule(setTodoDue(board.snapshot, shapeId, todoId, change.reschedule.dueDate), shapeId, todoId, change.reschedule.schedule)
                        : setTodoDue(board.snapshot, shapeId, todoId, change.dueDate)
        if (snapshot === board.snapshot) return false

        const updated: BoardRecord = { ...board, snapshot, updatedAt: Date.now() }
        saveBoard(updated)
        setBoards(prev => prev.map(b => b.id === boardId ? updated : b))

        const todos = getSnapshotStore(snapshot)[shapeId]?.props?.todos
        emitAppEvent('update-shape-props-in-editor', { shapeId, props: { todos } })
        return true
    }, [boards, setBoards])

    /**
     * 在指定白板建一張多項待辦卡（MCP 的 add_todo_card）。目標檢查由呼叫端先做（mcpTools.checkTodoTarget）。
     * 同 handleAddCardToInbox 走 snapshot＋事件兩條路：沒開著的板改 snapshot 就好；
     * 開著的板靠 quick-capture-card 事件讓 editor 即時建同一張卡（帶 snapshot 裡那份 todos，id 才對得上）。
     */
    const handleAddTodoCard = useCallback((boardId: string, title: string, items: TodoItemInput[]) => {
        const board = boards.find(b => b.id === boardId && !b.deletedAt)
        if (!board) return null
        // 只有 MCP（add_todo_card）會走這裡：記 source，收件匣據此分「Claude 放的」
        const { snapshot, shapeId, x, y } = appendQuickCaptureCard(board.snapshot, '', 'td', { title, items }, board.isInbox ? 'grid' : 'beside', { source: 'claude' })
        const updated: BoardRecord = { ...board, snapshot, updatedAt: Date.now() }
        saveBoard(updated)
        setBoards(prev => prev.map(b => b.id === boardId ? updated : b))
        const p = getSnapshotStore(snapshot)[shapeId]?.props as {
            type: 'todo'; text: string; h: number
            todos: { id: string; text: string; checked: boolean; dueDate: string | null }[]
        }
        const meta = getSnapshotStore(snapshot)[shapeId]?.meta as Record<string, unknown> | undefined
        emitAppEvent('quick-capture-card', { text: '', x, y, shapeId, boardId, h: p.h, kind: { type: p.type, text: p.text, todos: p.todos }, meta })
        return { boardId, cardId: shapeId, todos: p.todos.map(t => ({ todoId: t.id, text: t.text, dueDate: t.dueDate })) }
    }, [boards, setBoards])

    /** 在既有待辦卡最後面追加一項（MCP 的 add_todo_item）；找不到或不是待辦卡回 null */
    const handleAddTodoItem = useCallback((boardId: string, shapeId: string, text: string, dueDate: string | null): string | null => {
        const board = boards.find(b => b.id === boardId && !b.deletedAt)
        if (!board?.snapshot) return null
        const result = appendTodoItem(board.snapshot, shapeId, text, dueDate)
        if (!result) return null
        const updated: BoardRecord = { ...board, snapshot: result.snapshot, updatedAt: Date.now() }
        saveBoard(updated)
        setBoards(prev => prev.map(b => b.id === boardId ? updated : b))
        const todos = getSnapshotStore(result.snapshot)[shapeId]?.props?.todos
        emitAppEvent('update-shape-props-in-editor', { shapeId, props: { todos } })
        return result.todoId
    }, [boards, setBoards])

    return { handleEditTodo, handleAddTodoCard, handleAddTodoItem }
}
