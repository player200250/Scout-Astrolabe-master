// src/utils/todoScan.test.ts
//
// 已封存／在垃圾桶的白板，待辦不算進任務（總清單「開發 3＋」問題 1）。
// 任務中心、側欄徽章、MCP、行事曆各自掃待辦，這裡一起驗它們都套上同一個判斷。
import { describe, it, expect } from 'vitest'
import type { BoardRecord } from '../db'
import { scanBoards, boardHasLiveTasks } from './todoScan'
import { countDueTodos } from '../hooks/useOverdueStats'
import { listTodos } from './mcpTools'
import { buildDayTimeline } from './calendarViews'

const TODAY = '2026-12-14'

function board(id: string, over: Partial<BoardRecord> = {}): BoardRecord {
    return {
        id, name: id, thumbnail: null, updatedAt: 0,
        snapshot: {
            document: {
                store: {
                    [`shape:${id}`]: {
                        typeName: 'shape', id: `shape:${id}`, type: 'card', x: 0, y: 0, parentId: 'page:page',
                        props: { type: 'todo', text: '卡', todos: [{ id: `t_${id}`, text: `${id} 的待辦`, checked: false, dueDate: TODAY }] },
                    },
                },
                schema: { schemaVersion: 2, sequences: {} },
            },
            session: {},
        } as unknown as BoardRecord['snapshot'],
        ...over,
    }
}

const boards = [
    board('live'),
    board('archived', { status: 'archived' }),
    board('pinned', { status: 'pinned' }),
    board('trashed', { deletedAt: 1 }),
]

describe('boardHasLiveTasks', () => {
    it('一般、釘選 ⇒ 算；封存、垃圾桶 ⇒ 不算', () => {
        expect(boards.map(boardHasLiveTasks)).toEqual([true, false, true, false])
    })
})

describe('封存／垃圾桶白板的待辦不出現', () => {
    it('scanBoards（任務中心、番茄鐘選任務）', () => {
        expect(scanBoards(boards).map(t => t.boardId)).toEqual(['live', 'pinned'])
    })

    it('scanBoards includeArchived ⇒ 全部都掃（週回顧比對「這句待辦是否已存在」用）', () => {
        expect(scanBoards(boards, { includeArchived: true })).toHaveLength(4)
    })

    it('countDueTodos（側欄徽章、逾期提醒）', () => {
        expect(countDueTodos(boards, TODAY).todayCount).toBe(2)
    })

    it('MCP list_todos', () => {
        expect(listTodos(boards, 'open', TODAY).items.map(t => t.boardId)).toEqual(['live', 'pinned'])
    })

    it('行事曆的日視圖', () => {
        const day = buildDayTimeline(boards, new Date(`${TODAY}T12:00:00`))
        expect(day.todos.map(t => t.boardId).sort()).toEqual(['live', 'pinned'])
    })
})
