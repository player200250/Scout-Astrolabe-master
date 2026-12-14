// src/utils/noDuePlanning.ts — 週回顧「排無截止日」：挑出沒日期的待辦，放最久的排前面（開發 4）
import type { BoardRecord } from '../db'
import { scanBoards, type TaskItem } from './todoScan'
import { getCardShapes } from './snapshot'

/** 每週建議排幾項 */
export const NODUE_WEEKLY_GOAL = 2

/**
 * 沒截止日、沒勾、沒暫緩的待辦（封存白板不算，跟任務中心同一個判斷）。
 * 「放多久」以卡片建立時間為準；舊卡沒有建立時間，就用白板最後修改時間代替。
 * 待辦項目本身沒有建立時間，同一張卡的照卡上的順序。
 */
export function pickNoDueTasks(boards: BoardRecord[]): TaskItem[] {
    const age = new Map<string, number>()
    for (const b of boards) {
        if (!b.snapshot) continue
        for (const s of getCardShapes(b.snapshot)) {
            const created = (s as { meta?: { createdAt?: unknown } }).meta?.createdAt
            const t = typeof created === 'number' ? created
                : typeof created === 'string' ? Date.parse(created) : NaN
            age.set(`${b.id}|${s.id}`, Number.isFinite(t) ? t : b.updatedAt)
        }
    }
    const items = scanBoards(boards).filter(t => !t.checked && !t.paused && !t.dueDate)
    const ageOf = (t: TaskItem) => age.get(`${t.boardId}|${t.shapeId}`) ?? Infinity
    // sort 是穩定排序：同一張卡的項目維持原順序
    return items.map((t, i) => ({ t, i })).sort((a, b) => ageOf(a.t) - ageOf(b.t) || a.i - b.i).map(x => x.t)
}

const scheduledKey = (weekKey: string) => `weekly-nodue-scheduled-${weekKey}`

/** 這週在週回顧排了幾項（存在本機；換週自動歸零） */
export function readScheduledCount(weekKey: string): number {
    try { return Number(localStorage.getItem(scheduledKey(weekKey))) || 0 } catch { return 0 }
}

export function writeScheduledCount(weekKey: string, n: number): void {
    try { localStorage.setItem(scheduledKey(weekKey), String(n)) } catch { /* empty */ }
}
