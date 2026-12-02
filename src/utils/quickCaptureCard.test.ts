// src/utils/quickCaptureCard.test.ts
import { describe, it, expect } from 'vitest'
import { appendQuickCaptureCard } from './quickCaptureCard'
import { getSnapshotStore } from './snapshot'

describe('appendQuickCaptureCard', () => {
    it('預設建文字卡', () => {
        const { snapshot, shapeId } = appendQuickCaptureCard(null, '一段話')
        const p = getSnapshotStore(snapshot)[shapeId]?.props as Record<string, unknown>
        expect(p.type).toBe('text')
        expect(p.text).toBe('<p>一段話</p>')
        expect(p.todos).toEqual([])
    })

    it('多行文字存成一行一段，不會被編輯器併成一段', () => {
        const { snapshot, shapeId } = appendQuickCaptureCard(null, '第一件\r\n第二件\na < b')
        const p = getSnapshotStore(snapshot)[shapeId]?.props as Record<string, unknown>
        expect(p.text).toBe('<p>第一件</p><p>第二件</p><p>a &lt; b</p>')
    })

    it('帶 todo：建成單項待辦卡，項目帶到期日、卡片標題另給', () => {
        const { snapshot, shapeId } = appendQuickCaptureCard(null, 'Spine 綁骨', 'goal', { title: '第 47 週定的下週目標', dueDate: '2026-11-27' })
        const p = getSnapshotStore(snapshot)[shapeId]?.props as { type: string; text: string; todos: { id: string; text: string; checked: boolean; dueDate: string | null }[] }
        expect(shapeId.startsWith('shape:goal_')).toBe(true)
        expect(p.type).toBe('todo')
        expect(p.text).toBe('第 47 週定的下週目標')
        expect(p.todos).toHaveLength(1)
        expect(p.todos[0]).toMatchObject({ text: 'Spine 綁骨', checked: false, dueDate: '2026-11-27' })
        expect(p.todos[0].id).toBeTruthy()
    })
})

describe('appendQuickCaptureCard：多項待辦卡（MCP add_todo_card）', () => {
    type P = { type: string; text: string; h: number; todos: { id: string; text: string; checked: boolean; dueDate: string | null }[] }
    const items = [
        { text: '線稿', dueDate: '2026-12-05' },
        { text: '上色', dueDate: null },
        { text: '綁骨', dueDate: '2026-12-10' },
    ]

    it('一張 td 卡，項目數量、文字、到期日都對，id 不重複', () => {
        const { snapshot, shapeId } = appendQuickCaptureCard(null, '', 'td', { title: '女主角', items })
        const p = getSnapshotStore(snapshot)[shapeId]?.props as P
        expect(shapeId.startsWith('shape:td_')).toBe(true)
        expect(p.type).toBe('todo')
        expect(p.text).toBe('女主角')
        expect(p.todos.map(t => [t.text, t.dueDate, t.checked])).toEqual([['線稿', '2026-12-05', false], ['上色', null, false], ['綁骨', '2026-12-10', false]])
        expect(new Set(p.todos.map(t => t.id)).size).toBe(3)
        expect(p.h).toBeGreaterThan(120)
    })

    it('beside：放在既有內容右側、對齊上緣，不和任何卡重疊', () => {
        const first = appendQuickCaptureCard(null, '舊卡')
        const old = getSnapshotStore(first.snapshot)[first.shapeId]
        const { x, y } = appendQuickCaptureCard(first.snapshot, '', 'td', { title: '', items }, 'beside')
        expect(x).toBeGreaterThanOrEqual((old.x ?? 0) + Number(old.props?.w ?? 0))
        expect(y).toBe(old.y)
    })
})
