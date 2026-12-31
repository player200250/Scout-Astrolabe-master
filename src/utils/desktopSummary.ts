// src/utils/desktopSummary.ts
//
// Scout Desktop（第二個視窗）與主視窗之間的契約，以及摘要的計算。
//
// 邊界（見 docs/adr/0009-scout-desktop-scope.md）：主視窗是唯一的資料來源與寫入者。
// Desktop 不碰 Dexie、不碰 snapshot，只收這份小摘要、送下面這幾種指令回主視窗。
// 所以這裡只能放「主視窗算得出來、Desktop 看得懂」的東西——縮圖、卡片 HTML、日記內容都不放。
//
// 本檔零 runtime 依賴（只有 import type 與純函式），Desktop 端只 import type。

import type { BoardRecord } from '../db'
import { getCardShapes } from './snapshot'
import { inboxActiveCount } from './inboxModel'
import { boardHasLiveTasks } from './todoScan'
import { findJournalCard } from './journalCards'
import { toDateStr } from './date'
import { isPastDue } from './dueStatus'
import { isPausedTodo } from './todoPause'

/** 摘要裡最多帶幾筆待辦（畫面只顯示 5 筆，其餘算進「還有 N 項」） */
export const DESKTOP_TASK_LIMIT = 20
export const DESKTOP_RECENT_LIMIT = 5
/** 「7 天內到期」看幾天：明天起算到 today + 7（含） */
export const DESKTOP_UPCOMING_DAYS = 7
/** 快速筆記長度上限：main process 也會擋一次 */
export const DESKTOP_NOTE_MAX = 5000
/** 搜尋字長度上限：main process 也會擋一次 */
export const DESKTOP_SEARCH_MAX = 200

export interface DesktopTaskItem {
    boardName: string
    text: string
    dueDate: string
    isOverdue: boolean
}

export interface DesktopSummary {
    version: 1
    generatedAt: number
    /** 主視窗計算時的「今天」；和 Desktop 自己的日期不同時，Desktop 要送 refresh 請主視窗重算 */
    today: string
    tasks: {
        overdueCount: number
        todayCount: number
        /** 逾期在前、同組內依到期日；最多 DESKTOP_TASK_LIMIT 筆 */
        items: DesktopTaskItem[]
    }
    /** 明天到 DESKTOP_UPCOMING_DAYS 天後到期、還沒完成的待辦（不含今天與逾期：那些在 tasks） */
    upcoming: {
        count: number
        /** 依到期日；最多 DESKTOP_TASK_LIMIT 筆 */
        items: DesktopTaskItem[]
    }
    recentBoards: { id: string; name: string; lastVisitedAt: number }[]
    journal: { hasEntryToday: boolean }
    inbox: { count: number }
}

/** Desktop → 主視窗的指令。白名單以外一律拒絕（main process 驗一次、主視窗再驗一次） */
export type DesktopCommand =
    | { type: 'open-board'; boardId: string }
    | { type: 'open-task-center' }
    | { type: 'open-journal' }
    | { type: 'open-inbox' }
    | { type: 'open-data-safety' }
    | { type: 'quick-capture'; text: string }
    /** 在主視窗打開快速切換並帶入這個字 */
    | { type: 'search'; query: string }
    | { type: 'refresh' }

export type DesktopCommandResult = { ok: true } | { ok: false; reason: 'not-ready' | 'invalid' }

/** 'YYYY-MM-DD' 加幾天（用本地日期算，不經過 UTC，避免跨時區差一天） */
function addDays(dateStr: string, days: number): string {
    const [y, m, d] = dateStr.split('-').map(Number)
    return toDateStr(new Date(y, m - 1, d + days))
}

export function buildDesktopSummary(boards: BoardRecord[], today: string, now: number): DesktopSummary {
    let overdueCount = 0
    let todayCount = 0
    const items: DesktopTaskItem[] = []
    const weekEnd = addDays(today, DESKTOP_UPCOMING_DAYS)
    const upcoming: DesktopTaskItem[] = []
    // 跟側邊欄徽章（countDueTodos）同一個範圍：封存與垃圾桶白板不算（boardHasLiveTasks），數字才對得上
    for (const board of boards) {
        if (!boardHasLiveTasks(board)) continue
        for (const shape of getCardShapes(board.snapshot)) {
            if (shape.props.type !== 'todo') continue
            for (const t of shape.props.todos ?? []) {
                if (t.checked || !t.dueDate || isPausedTodo(t)) continue
                if (t.dueDate > today) {
                    if (t.dueDate <= weekEnd) upcoming.push({ boardName: board.name, text: t.text, dueDate: t.dueDate, isOverdue: false })
                    continue
                }
                const overdue = isPastDue(t.dueDate, today)
                if (overdue) overdueCount++
                else todayCount++
                items.push({ boardName: board.name, text: t.text, dueDate: t.dueDate, isOverdue: overdue })
            }
        }
    }
    items.sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    upcoming.sort((a, b) => a.dueDate.localeCompare(b.dueDate))

    const recentBoards = boards
        .filter(b => !b.deletedAt && !b.isHome && !b.isInbox && !b.isJournal && !b.isFolder && b.lastVisitedAt)
        .sort((a, b) => (b.lastVisitedAt ?? 0) - (a.lastVisitedAt ?? 0))
        .slice(0, DESKTOP_RECENT_LIMIT)
        .map(b => ({ id: b.id, name: b.name, lastVisitedAt: b.lastVisitedAt ?? 0 }))

    const inboxBoard = boards.find(b => b.isInbox && !b.deletedAt)

    return {
        version: 1,
        generatedAt: now,
        today,
        tasks: { overdueCount, todayCount, items: items.slice(0, DESKTOP_TASK_LIMIT) },
        upcoming: { count: upcoming.length, items: upcoming.slice(0, DESKTOP_TASK_LIMIT) },
        recentBoards,
        // 所有 Journal 白板都找（Dashboard 只看第一塊，是已知的不一致）
        journal: { hasEntryToday: findJournalCard(boards, today) !== null },
        // 不含延後中、已轉成任務的（收件匣新版，開發 5）
        inbox: { count: inboxBoard ? inboxActiveCount(inboxBoard.snapshot, today) : 0 },
    }
}

/**
 * 兩份摘要是否「畫面上看起來一樣」——一樣就不必送 IPC。
 * generatedAt 每次都不同，不列入比較。
 */
export function sameDesktopSummary(a: DesktopSummary | null, b: DesktopSummary | null): boolean {
    if (!a || !b) return a === b
    return JSON.stringify({ ...a, generatedAt: 0 }) === JSON.stringify({ ...b, generatedAt: 0 })
}
