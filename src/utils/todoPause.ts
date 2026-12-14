// src/utils/todoPause.ts — 待辦暫緩（⏸）的共用規則
//
// 暫緩＝先收起來、之後還要做，沒有日期（跟收件匣「延後到某天」不同）。
// 暫緩的項目不出現在任務中心、番茄鐘、主頁／側欄數字、逾期提醒、行事曆、Scout Desktop、
// MCP list_todos 預設，只在任務中心底部「暫緩中 N 項」與週回顧「將來／也許」出現。
import type { TodoItem } from '../components/card-shape/type/CardShape'

type PausableTodo = Pick<TodoItem, 'checked'> & { paused?: boolean | null }

/** 這項現在是暫緩狀態嗎（已勾的不算：勾掉時會一併清掉暫緩） */
export function isPausedTodo(t: PausableTodo): boolean {
    return !!t.paused && !t.checked
}

/** 暫緩一項；已勾的不動（回傳原物件） */
export function pauseTodoItem<T extends TodoItem>(t: T, now: Date = new Date()): T {
    if (t.checked || t.paused) return t
    return { ...t, paused: true, pausedAt: now.toISOString() }
}

/**
 * 恢復一項。原本的截止日保留；但已經過了就清成 null（回到「無截止日」），
 * 不要一恢復就變成逾期。排好的時段若也過了一併清掉。
 */
export function resumeTodoItem<T extends TodoItem>(t: T, todayStr: string): T {
    if (!t.paused) return t
    const next = { ...t }
    delete next.paused
    delete next.pausedAt
    if (next.dueDate && next.dueDate < todayStr) next.dueDate = null
    if (next.scheduledStart && next.scheduledStart.slice(0, 10) < todayStr) {
        next.scheduledStart = null
        next.scheduledEnd = null
    }
    return next
}

/** 勾掉時清掉暫緩（「✓ 不做了」或直接在卡上打勾） */
export function clearPauseOnCheck<T extends TodoItem>(t: T): T {
    if (!t.checked || (!t.paused && !t.pausedAt)) return t
    const next = { ...t }
    delete next.paused
    delete next.pausedAt
    return next
}

/** 白板卡片右鍵：暫緩／恢復單項或整張卡。回傳新陣列；沒變就回傳原陣列 */
export function setPausedInTodos<T extends TodoItem>(
    todos: T[], target: string | 'all', paused: boolean, todayStr: string, now: Date = new Date(),
): T[] {
    let changed = false
    const next = todos.map(t => {
        if (target !== 'all' && t.id !== target) return t
        const n = paused ? pauseTodoItem(t, now) : resumeTodoItem(t, todayStr)
        if (n !== t) changed = true
        return n
    })
    return changed ? next : todos
}
