// src/utils/taskFolders.ts — 任務中心「依資料夾」的分組（純函式，方便測試）
//
// 使用者拍板（2026-12-16，方案 A）：白板在哪個資料夾，它的待辦就歸那一組；沒有資料夾的白板各自一組。
// 不做任務自己的清單、不做標籤分組。
import type { BoardRecord } from '../db'
import type { TaskItem } from './todoScan'
import { matchesQuery } from './taskCenterBoard'

export interface TaskFolderGroup {
    /** folder:<id> 或 board:<id> */
    key: string
    name: string
    isFolder: boolean
    /** 未完成、沒暫緩的數量（不受搜尋影響） */
    count: number
}

export interface TaskFolderColumn {
    group: TaskFolderGroup
    /** 有截止日的，由早到晚 */
    dated: TaskItem[]
    undated: TaskItem[]
    /** 已完成（勾了「顯示已完成」才有），排在欄的最下面一段 */
    done: TaskItem[]
}

/** boardId → 組。資料夾已經不在（刪除或在垃圾桶）就當作沒有資料夾。 */
export function groupKeyByBoard(boards: BoardRecord[]): Map<string, { key: string; name: string; isFolder: boolean }> {
    const folders = new Map(boards.filter(b => b.isFolder && !b.deletedAt).map(b => [b.id, b.name]))
    return new Map(boards.filter(b => !b.isFolder).map(b => {
        const folderName = b.folderId ? folders.get(b.folderId) : undefined
        return [b.id, folderName !== undefined
            ? { key: `folder:${b.folderId}`, name: folderName, isFolder: true }
            : { key: `board:${b.id}`, name: b.name, isFolder: false }]
    }))
}

/**
 * 有未完成待辦的組，排好順序：最早的截止日（含逾期）越早越前面；
 * 整組沒日期的排後面、依數量多到少；同分依名稱。
 * includeDone：只剩已完成項目的組也列出來（數量 0，排最後）。
 */
export function listTaskGroups(items: TaskItem[], boards: BoardRecord[], includeDone = false): TaskFolderGroup[] {
    const byBoard = groupKeyByBoard(boards)
    const groups = new Map<string, TaskFolderGroup & { earliest: string }>()
    for (const item of items) {
        if (item.paused || (item.checked && !includeDone)) continue
        const g = byBoard.get(item.boardId)
        if (!g) continue
        const cur = groups.get(g.key) ?? { ...g, count: 0, earliest: '' }
        if (!item.checked) {
            cur.count++
            if (item.dueDate && (!cur.earliest || item.dueDate < cur.earliest)) cur.earliest = item.dueDate
        }
        groups.set(g.key, cur)
    }
    return [...groups.values()]
        .sort((a, b) => {
            if (a.earliest !== b.earliest) return !a.earliest ? 1 : !b.earliest ? -1 : a.earliest < b.earliest ? -1 : 1
            // 有日期的同分直接比名稱；數量只用來排整組沒日期的
            return (a.earliest ? 0 : b.count - a.count) || a.name.localeCompare(b.name, 'zh-Hant')
        })
        .map(({ key, name, isFolder, count }) => ({ key, name, isFolder, count }))
}

/** 搜尋時左邊清單的數字：各組未完成、沒暫緩、符合搜尋的數量。沒列到的組＝0。 */
export function countMatches(items: TaskItem[], boards: BoardRecord[], query: string): Map<string, number> {
    const byBoard = groupKeyByBoard(boards)
    const out = new Map<string, number>()
    for (const item of items) {
        const key = byBoard.get(item.boardId)?.key
        if (!key || item.checked || item.paused || !matchesQuery(item, query)) continue
        out.set(key, (out.get(key) ?? 0) + 1)
    }
    return out
}

/** 依資料夾的欄。搜尋後沒有符合項目的組不列。 */
export function folderColumns(
    items: TaskItem[], boards: BoardRecord[], groups: TaskFolderGroup[], query: string, showDone: boolean,
): TaskFolderColumn[] {
    const byBoard = groupKeyByBoard(boards)
    const cols = new Map(groups.map(g => [g.key, { group: g, dated: [], undated: [], done: [] } as TaskFolderColumn]))
    for (const item of items) {
        if (item.paused || (!showDone && item.checked) || !matchesQuery(item, query)) continue
        const col = cols.get(byBoard.get(item.boardId)?.key ?? '')
        if (col) (item.checked ? col.done : item.dueDate ? col.dated : col.undated).push(item)
    }
    for (const col of cols.values()) col.dated.sort((a, b) => a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0)
    return [...cols.values()].filter(c => c.dated.length + c.undated.length + c.done.length > 0)
}
