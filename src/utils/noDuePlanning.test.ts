// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import type { BoardRecord } from '../db'
import { pickNoDueTasks, readScheduledCount, writeScheduledCount } from './noDuePlanning'

afterEach(() => localStorage.clear())

const card = (id: string, todos: object[], createdAt?: unknown) => ({
    typeName: 'shape', id, type: 'card', x: 0, y: 0, parentId: 'page:page',
    props: { type: 'todo', text: '卡', todos },
    ...(createdAt !== undefined ? { meta: { createdAt } } : {}),
})

const board = (id: string, updatedAt: number, shapes: ReturnType<typeof card>[], extra: object = {}) => ({
    id, name: id, thumbnail: null, updatedAt,
    snapshot: {
        document: { store: Object.fromEntries(shapes.map(s => [s.id, s])), schema: { schemaVersion: 2, sequences: {} } },
        session: {},
    },
    ...extra,
}) as unknown as BoardRecord

describe('pickNoDueTasks', () => {
    it('只挑沒日期、沒勾、沒暫緩的', () => {
        const b = board('b', 0, [card('shape:c', [
            { id: '1', text: '要', checked: false },
            { id: '2', text: '有日期', checked: false, dueDate: '2026-12-20' },
            { id: '3', text: '已勾', checked: true },
            { id: '4', text: '暫緩', checked: false, paused: true },
            { id: '5', text: '也要', checked: false, dueDate: null },
        ])])
        expect(pickNoDueTasks([b]).map(t => t.todoText)).toEqual(['要', '也要'])
    })

    it('封存白板不算', () => {
        const b = board('b', 0, [card('shape:c', [{ id: '1', text: 'x', checked: false }])], { status: 'archived' })
        expect(pickNoDueTasks([b])).toEqual([])
    })

    it('卡片建立越早越前面；沒建立時間的用白板修改時間；同卡維持原順序', () => {
        const b1 = board('b1', 5000, [
            card('shape:new', [{ id: 'n', text: '新卡', checked: false }], 3000),
            card('shape:old', [{ id: 'o1', text: '舊卡一', checked: false }, { id: 'o2', text: '舊卡二', checked: false }], new Date(1000).toISOString()),
        ])
        const b2 = board('b2', 2000, [card('shape:nometa', [{ id: 'm', text: '沒時間', checked: false }])])
        expect(pickNoDueTasks([b1, b2]).map(t => t.todoText)).toEqual(['舊卡一', '舊卡二', '沒時間', '新卡'])
    })
})

describe('本週已排幾項', () => {
    it('按週分開記，沒記過是 0', () => {
        expect(readScheduledCount('2026-W51')).toBe(0)
        writeScheduledCount('2026-W51', 2)
        expect(readScheduledCount('2026-W51')).toBe(2)
        expect(readScheduledCount('2026-W52')).toBe(0)
    })
})
