// src/utils/todoPause.test.ts — 待辦暫緩（⏸）：規則本身，以及各處都不列暫緩項目
import { describe, it, expect } from 'vitest'
import type { BoardRecord } from '../db'
import type { TLEditorSnapshot } from 'tldraw'
import type { TodoItem } from '../components/card-shape/type/CardShape'
import { isPausedTodo, pauseTodoItem, resumeTodoItem, clearPauseOnCheck, setPausedInTodos } from './todoPause'
import { setTodoPaused, toggleTodo } from './snapshotPatch'
import { getSnapshotStore } from './snapshot'
import { scanBoards } from './todoScan'
import { groupTasks } from './taskCenterBoard'
import { countDueTodos } from '../hooks/useOverdueStats'
import { listTodos, parseMcpArgs } from './mcpTools'
import { buildDayTimeline } from './calendarViews'
import { buildAgenda } from './calendarEvents'
import { buildDesktopSummary } from './desktopSummary'

const TODAY = '2026-12-14'
const NOW = new Date('2026-12-14T10:00:00')

const todo = (over: Partial<TodoItem> = {}): TodoItem => ({ id: 'a', text: 'x', checked: false, ...over })

describe('暫緩規則', () => {
    it('暫緩：標記＋時間；已勾的不動', () => {
        expect(pauseTodoItem(todo(), NOW)).toMatchObject({ paused: true, pausedAt: NOW.toISOString() })
        const done = todo({ checked: true })
        expect(pauseTodoItem(done, NOW)).toBe(done)
    })

    it('恢復：截止日還沒過 ⇒ 保留', () => {
        const r = resumeTodoItem(todo({ paused: true, pausedAt: 'x', dueDate: '2026-12-20' }), TODAY)
        expect(r.dueDate).toBe('2026-12-20')
        expect(r.paused).toBeUndefined()
        expect(r.pausedAt).toBeUndefined()
    })

    it('恢復：截止日已過 ⇒ 清成 null（不要一恢復就逾期）；今天到期的保留', () => {
        expect(resumeTodoItem(todo({ paused: true, dueDate: '2026-12-01' }), TODAY).dueDate).toBeNull()
        expect(resumeTodoItem(todo({ paused: true, dueDate: TODAY }), TODAY).dueDate).toBe(TODAY)
    })

    it('恢復：排好的時段已過也清掉', () => {
        const r = resumeTodoItem(todo({ paused: true, scheduledStart: '2026-12-01T14:00', scheduledEnd: '2026-12-01T15:00' }), TODAY)
        expect(r.scheduledStart).toBeNull()
        expect(r.scheduledEnd).toBeNull()
    })

    it('勾掉時清掉暫緩；已勾的暫緩不算暫緩', () => {
        expect(clearPauseOnCheck(todo({ checked: true, paused: true, pausedAt: 'x' }))).toEqual(todo({ checked: true }))
        expect(isPausedTodo({ checked: true, paused: true })).toBe(false)
    })

    it('整張卡暫緩只影響還沒勾的項目；沒變就回原陣列', () => {
        const todos = [todo({ id: 'a' }), todo({ id: 'b', checked: true }), todo({ id: 'c' })]
        const next = setPausedInTodos(todos, 'all', true, TODAY, NOW)
        expect(next.map(t => !!t.paused)).toEqual([true, false, true])
        expect(setPausedInTodos(next, 'all', true, TODAY, NOW)).toBe(next)
        expect(setPausedInTodos(next, 'all', false, TODAY).some(t => t.paused)).toBe(false)
    })
})

function snap(todos: TodoItem[]) {
    return {
        document: {
            store: {
                'shape:c': {
                    typeName: 'shape', id: 'shape:c', type: 'card', x: 0, y: 0, parentId: 'page:page',
                    props: { type: 'todo', text: '卡', todos },
                },
            },
            schema: { schemaVersion: 2, sequences: {} },
        },
        session: {},
    } as unknown as TLEditorSnapshot
}

const firstTodo = (s: TLEditorSnapshot) => ((getSnapshotStore(s)['shape:c']?.props?.todos ?? []) as TodoItem[])[0]!

describe('snapshotPatch', () => {
    it('setTodoPaused 暫緩／恢復，恢復時過期截止日清掉', () => {
        const s1 = setTodoPaused(snap([todo({ dueDate: '2026-12-01' })]), 'shape:c', 'a', true, TODAY, NOW)
        expect(firstTodo(s1).paused).toBe(true)
        const s2 = setTodoPaused(s1, 'shape:c', 'a', false, TODAY)
        const t = firstTodo(s2)
        expect(t.paused).toBeUndefined()
        expect(t.dueDate).toBeNull()
    })

    it('沒變（已勾、已經是那個狀態）回傳原 snapshot', () => {
        const s = snap([todo({ checked: true })])
        expect(setTodoPaused(s, 'shape:c', 'a', true, TODAY)).toBe(s)
    })

    it('toggleTodo 勾掉時清掉暫緩（週回顧「不做了」）', () => {
        const s = toggleTodo(snap([todo({ paused: true, pausedAt: 'x' })]), 'shape:c', 'a', true)
        const t = firstTodo(s)
        expect(t.checked).toBe(true)
        expect(t.paused).toBeUndefined()
    })
})

describe('暫緩的項目不出現在任務各處', () => {
    const b: BoardRecord = {
        id: 'b', name: '板', thumbnail: null, updatedAt: 0,
        snapshot: snap([
            todo({ id: 'live', text: '一般', dueDate: TODAY }),
            todo({ id: 'p1', text: '暫緩今天', dueDate: TODAY, paused: true }),
            todo({ id: 'p2', text: '暫緩逾期', dueDate: '2026-12-01', paused: true }),
        ]),
    }

    it('scanBoards 有標記；任務中心分組不含暫緩', () => {
        const items = scanBoards([b])
        expect(items.filter(t => t.paused).map(t => t.todoId)).toEqual(['p1', 'p2'])
        const groups = groupTasks(items, '', false, TODAY, '2026-12-21')
        expect(Object.values(groups).flat().map(t => t.todoId)).toEqual(['live'])
    })

    it('主頁／側欄數字、逾期提醒', () => {
        expect(countDueTodos([b], TODAY)).toEqual({ overdueCount: 0, todayCount: 1 })
    })

    it('行事曆日檢視、議程', () => {
        expect(buildDayTimeline([b], new Date(2026, 11, 14)).todos.map(t => t.todoId)).toEqual(['live'])
        expect(buildAgenda([b], new Date(2026, 11, 14)).todos.map(t => t.todoText)).toEqual(['一般'])
    })

    it('Scout Desktop', () => {
        const s = buildDesktopSummary([b], TODAY, NOW.getTime())
        expect(s.tasks.items.map(t => t.text)).toEqual(['一般'])
    })

    it('MCP list_todos：open／overdue／today 不含暫緩；paused 只列暫緩；每項附 paused', () => {
        expect(listTodos([b], 'open', TODAY).items.map(t => t.todoId)).toEqual(['live'])
        expect(listTodos([b], 'overdue', TODAY).total).toBe(0)
        expect(listTodos([b], 'today', TODAY).items.map(t => t.todoId)).toEqual(['live'])
        expect(listTodos([b], 'paused', TODAY).items.map(t => t.todoId).sort()).toEqual(['p1', 'p2'])
        expect(listTodos([b], 'all', TODAY).items.find(t => t.todoId === 'p1')?.paused).toBe(true)
    })

    it('MCP 參數：set_todo_paused、filter=paused', () => {
        expect(parseMcpArgs('set_todo_paused', { boardId: 'b', cardId: 'shape:c', todoId: 'a', paused: true }))
            .toEqual({ tool: 'set_todo_paused', boardId: 'b', cardId: 'shape:c', todoId: 'a', paused: true })
        expect(typeof parseMcpArgs('set_todo_paused', { boardId: 'b', cardId: 'shape:c', todoId: 'a' })).toBe('string')
        expect(parseMcpArgs('list_todos', { filter: 'paused' })).toEqual({ tool: 'list_todos', filter: 'paused' })
    })
})
