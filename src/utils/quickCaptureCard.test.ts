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
