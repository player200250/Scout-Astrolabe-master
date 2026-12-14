// src/utils/todoScan.ts — 把所有白板上的待辦項目攤平成一張清單
//
// 任務中心與番茄鐘的「綁哪個待辦」都要這份清單，所以從 TaskCenter.tsx 抽出來共用。
import { isPausedTodo } from './todoPause'
import type { BoardRecord } from '../db'
import { getCardShapes } from './snapshot'

export interface TaskItem {
    boardId: string
    boardName: string
    shapeId: string
    cardTitle: string
    todoId: string
    todoText: string
    dueDate: string
    checked: boolean
    /** 綁這項跑完的番茄數 */
    focusCount: number
    /** 行事曆排的時段（拖曳改日期時要清掉、復原時要放回） */
    scheduledStart?: string
    scheduledEnd?: string
    x: number
    y: number
    /** 暫緩中（⏸）。任務中心分組、番茄鐘都不列，只放在「暫緩中 N 項」 */
    paused?: boolean
}

/**
 * 這塊白板上的待辦要不要算進「任務」：已封存或在垃圾桶的白板不算。
 * 任務中心、番茄鐘選任務、主頁與側欄的數字、逾期提醒、行事曆、Scout Desktop、MCP list_todos 都用這一個判斷，
 * 數字才會彼此對得上。（以前各自掃、都沒看封存 ⇒ 封存白板的待辦照樣出現。）
 */
export function boardHasLiveTasks(board: Pick<BoardRecord, 'deletedAt' | 'status'>): boolean {
    return !board.deletedAt && board.status !== 'archived'
}

/** includeArchived：連封存／垃圾桶白板一起掃（只用在「這句待辦是不是已經有了」這類比對） */
export function scanBoards(boards: BoardRecord[], opts?: { includeArchived?: boolean }): TaskItem[] {
    const items: TaskItem[] = []
    const seen = new Set<string>()
    for (const board of boards) {
        if (!opts?.includeArchived && !boardHasLiveTasks(board)) continue
        for (const shape of getCardShapes(board.snapshot)) {
            if (shape.props.type !== 'todo') continue
            for (const t of shape.props.todos ?? []) {
                if (!t.text) continue
                const dedupKey = `${board.id}-${t.id}`
                if (seen.has(dedupKey)) continue
                seen.add(dedupKey)
                items.push({
                    boardId: board.id, boardName: board.name, shapeId: shape.id,
                    cardTitle: shape.props.text || '', todoId: t.id, todoText: t.text,
                    dueDate: t.dueDate ?? '', checked: !!t.checked,
                    focusCount: typeof t.focusCount === 'number' ? t.focusCount : 0,
                    ...(t.scheduledStart && t.scheduledEnd ? { scheduledStart: t.scheduledStart, scheduledEnd: t.scheduledEnd } : {}),
                    x: shape.x ?? 0, y: shape.y ?? 0,
                    ...(isPausedTodo(t) ? { paused: true } : {}),
                })
            }
        }
    }
    return items
}
