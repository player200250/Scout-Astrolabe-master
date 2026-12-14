// src/hooks/useTaskPause.ts — 任務中心／週回顧的「⏸ 暫緩」「▶ 恢復」「✓ 不做了」，附復原
import { useCallback, useEffect, useRef } from 'react'
import type { TaskItem } from '../utils/todoScan'
import type { TodoChange } from './useTodoEdits'
import { showToast } from '../utils/toast'
import { UNDO_MS } from './usePomodoro'

type EditTodo = (boardId: string, shapeId: string, todoId: string, change: TodoChange) => boolean
type TaskRef = Pick<TaskItem, 'boardId' | 'shapeId' | 'todoId'>

export function useTaskPause(editTodo: EditTodo) {
    // 復原是幾秒後才按：要用當下最新的 editTodo（同 useTaskMove）
    const editRef = useRef(editTodo)
    useEffect(() => { editRef.current = editTodo }, [editTodo])

    const run = useCallback((t: TaskRef, change: TodoChange, label: string, undo: TodoChange) => {
        if (!editRef.current(t.boardId, t.shapeId, t.todoId, change)) {
            showToast('改不了：這項待辦找不到了', 'error')
            return
        }
        showToast(label, 'info', {
            durationMs: UNDO_MS,
            action: { label: '復原', run: () => { editRef.current(t.boardId, t.shapeId, t.todoId, undo) } },
        })
    }, [])

    const pauseTask = useCallback((t: TaskRef) =>
        run(t, { paused: true }, '已暫緩（週回顧「將來／也許」再看）', { paused: false }), [run])
    // 恢復的復原＝再暫緩；截止日若因過期被清掉，復原不會補回（要的話在卡上重設）
    const resumeTask = useCallback((t: TaskRef) =>
        run(t, { paused: false }, '已恢復，回到任務中心', { paused: true }), [run])
    const dropTask = useCallback((t: TaskRef) =>
        run(t, { checked: true }, '已勾掉（不做了）', { checked: false }), [run])

    return { pauseTask, resumeTask, dropTask }
}
