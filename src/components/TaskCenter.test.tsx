// @vitest-environment jsdom
// 任務中心長文字：兩行截斷時才有「展開」；點了只展開這一項、不跳白板（開發 8）
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { TaskCard, TaskCenter } from './TaskCenter'
import type { BoardRecord } from '../db'
import type { TaskItem } from '../utils/todoScan'

afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear() })

const item = (todoText: string): TaskItem => ({
    boardId: 'b1', boardName: '板', shapeId: 'shape:c1', cardTitle: '卡', todoId: 't1',
    todoText, dueDate: '', checked: false, focusCount: 0, x: 0, y: 0,
})

/** jsdom 不排版：用 scrollHeight 假裝文字有幾行（每行 19px、可視兩行 38px） */
function fakeLines(lines: number) {
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
        return (this as HTMLElement).dataset?.testid === 'task-text' ? lines * 19 : 0
    })
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
        return (this as HTMLElement).dataset?.testid === 'task-text' ? Math.min(lines, 2) * 19 : 0
    })
}

describe('TaskCard 展開', () => {
    it('短文字不顯示「展開」，滑鼠移上去有全文 title', () => {
        fakeLines(1)
        const { container } = render(<TaskCard item={item('短')} todayStr="2026-12-14" weekStr="2026-12-21" onJump={vi.fn()} />)
        expect(screen.queryByText('展開')).toBeNull()
        expect((container.firstChild as HTMLElement).title).toBe('短')
    })

    it('被截斷時顯示「展開」；點了展開、不跳白板，再點收起', () => {
        fakeLines(5)
        const onJump = vi.fn()
        render(<TaskCard item={item('很長'.repeat(100))} todayStr="2026-12-14" weekStr="2026-12-21" onJump={onJump} />)
        fireEvent.click(screen.getByText('展開'))
        expect(onJump).not.toHaveBeenCalled()
        expect(screen.getByTestId('task-text').style.webkitLineClamp).toBe('')
        fireEvent.click(screen.getByText('收起'))
        expect(screen.getByTestId('task-text').style.webkitLineClamp).toBe('2')
        expect(onJump).not.toHaveBeenCalled()
    })
})

describe('TaskCenter 暫緩', () => {
    const boards = [{
        id: 'b', name: '板', thumbnail: null, updatedAt: 0,
        snapshot: {
            document: {
                store: {
                    'shape:c': {
                        typeName: 'shape', id: 'shape:c', type: 'card', x: 0, y: 0, parentId: 'page:page',
                        props: { type: 'todo', text: '卡', todos: [
                            { id: 'a', text: '一般項目', checked: false },
                            { id: 'p', text: '暫緩項目', checked: false, paused: true },
                        ] },
                    },
                },
                schema: { schemaVersion: 2, sequences: {} },
            },
            session: {},
        },
    }] as unknown as BoardRecord[]

    it('分組不列暫緩；底部「暫緩中 1 項」點開才看得到，可恢復；一般項目有「暫緩」鈕', () => {
        const onResume = vi.fn(), onPause = vi.fn()
        localStorage.setItem('taskcenter-nodue-collapsed', 'false')  // 一般項目沒截止日：先把那欄展開
        render(<TaskCenter boards={boards} onJump={vi.fn()} onClose={vi.fn()} onPause={onPause} onResume={onResume} />)
        expect(screen.queryByText('⏸ 暫緩項目')).toBeNull()
        expect(screen.getAllByTestId('task-text').map(e => e.textContent)).toEqual(['一般項目'])
        fireEvent.click(screen.getByText(/暫緩中 1 項/))
        expect(screen.getByText('⏸ 暫緩項目')).toBeTruthy()
        fireEvent.click(screen.getByText('恢復'))
        expect(onResume).toHaveBeenCalledWith(expect.objectContaining({ todoId: 'p' }))
        fireEvent.click(screen.getByText('暫緩'))
        expect(onPause).toHaveBeenCalledWith(expect.objectContaining({ todoId: 'a' }))
    })
})

describe('TaskCenter 無截止日欄收起', () => {
    const boards = [{
        id: 'b', name: '板', thumbnail: null, updatedAt: 0,
        snapshot: {
            document: {
                store: {
                    'shape:c': {
                        typeName: 'shape', id: 'shape:c', type: 'card', x: 0, y: 0, parentId: 'page:page',
                        props: { type: 'todo', text: '卡', todos: [
                            { id: 'a', text: '沒日期一', checked: false },
                            { id: 'b', text: '沒日期二', checked: false },
                            { id: 'c', text: '有日期', checked: false, dueDate: '2099-01-01' },
                        ] },
                    },
                },
                schema: { schemaVersion: 2, sequences: {} },
            },
            session: {},
        },
    }] as unknown as BoardRecord[]
    const texts = () => screen.queryAllByTestId('task-text').map(e => e.textContent)

    it('預設收成窄條：看不到項目，但顯示數量，總數照算', () => {
        render(<TaskCenter boards={boards} onJump={vi.fn()} onClose={vi.fn()} />)
        expect(texts()).toEqual(['有日期'])
        const col = screen.getByTestId('column-noduedate')
        expect(col.textContent).toContain('無截止日')
        expect(col.textContent).toContain('2')
        expect(screen.getByText(/待辦 3/)).toBeTruthy()
    })

    it('點窄條展開、點「收起」收回，並記住上次狀態', () => {
        render(<TaskCenter boards={boards} onJump={vi.fn()} onClose={vi.fn()} />)
        fireEvent.click(screen.getByTitle(/展開「無截止日」/))
        expect(texts()).toEqual(['有日期', '沒日期一', '沒日期二'])
        expect(localStorage.getItem('taskcenter-nodue-collapsed')).toBe('false')
        cleanup()
        render(<TaskCenter boards={boards} onJump={vi.fn()} onClose={vi.fn()} />)
        expect(texts()).toHaveLength(3)
        fireEvent.click(screen.getByTitle('收起'))
        expect(texts()).toEqual(['有日期'])
        expect(localStorage.getItem('taskcenter-nodue-collapsed')).toBe('true')
    })
})
