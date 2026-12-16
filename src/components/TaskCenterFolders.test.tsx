// @vitest-environment jsdom
// 任務中心「依時間／依資料夾」＋左側資料夾清單（規格 2026-12-16 的測試段）
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { TaskCenter } from './TaskCenter'
import type { BoardRecord } from '../db'

afterEach(() => { cleanup(); localStorage.clear() })

type Todo = { t: string; due?: string; checked?: boolean; paused?: boolean }
const board = (id: string, name: string, todos: Todo[], over: Partial<BoardRecord> = {}) => ({
    id, name, thumbnail: null, updatedAt: 0,
    snapshot: {
        document: {
            store: {
                [`shape:${id}`]: {
                    typeName: 'shape', id: `shape:${id}`, type: 'card', x: 0, y: 0, parentId: 'page:page',
                    props: { type: 'todo', text: '卡', todos: todos.map((x, i) => ({ id: `${id}${i}`, text: x.t, checked: !!x.checked, dueDate: x.due, paused: x.paused })) },
                },
            },
            schema: { schemaVersion: 2, sequences: {} },
        },
        session: {},
    },
    ...over,
}) as unknown as BoardRecord
const folder = (id: string, name: string, over: Partial<BoardRecord> = {}) => ({ id, name, isFolder: true, snapshot: null, thumbnail: null, updatedAt: 0, ...over }) as BoardRecord

const boards = [
    folder('f1', '遊戲設計'), folder('gone', '已刪資料夾', { deletedAt: 1 }),
    board('inbox', '收件匣', [{ t: '匣一' }, { t: '匣二' }]),
    board('star', '星塵', [{ t: '星一' }, { t: '星二' }, { t: '星三' }], { folderId: 'f1' }),
    board('lvl', '關卡', [{ t: '關一' }], { folderId: 'f1' }),
    board('sr', 'Suitcase', [{ t: '晚', due: '2099-02-01' }, { t: '早', due: '2099-01-01' }, { t: '每天' }, { t: '緩', paused: true }, { t: '完', checked: true }]),
    board('debt', '技術債', [{ t: '債', due: '2099-03-01' }], { folderId: 'gone' }),
    board('arch', '封存板', [{ t: '封存的', due: '2099-01-01' }], { status: 'archived' }),
]
const open = (over: Partial<Parameters<typeof TaskCenter>[0]> = {}) => render(<TaskCenter boards={boards} onJump={vi.fn()} onClose={vi.fn()} {...over} />)
const texts = (el?: HTMLElement) => (el ? within(el) : screen).queryAllByTestId('task-text').map(e => e.textContent)
const cols = () => screen.queryAllByTestId(/^group-/).map(e => e.dataset.testid)
const rail = () => within(screen.getByRole('navigation', { name: '資料夾' }))
const view = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

describe('依資料夾分組', () => {
    it('歸組與順序：最早截止日優先，沒日期的依數量；資料夾不在就歸白板；封存不出現', () => {
        open(); view('依資料夾')
        expect(cols()).toEqual(['group-board:sr', 'group-board:debt', 'group-folder:f1', 'group-board:inbox'])
        expect(screen.queryByText('封存板')).toBeNull()
    })

    it('欄內只列有日期的、由早到晚；暫緩不列；單一白板組不重複顯示白板標籤，資料夾組照常', () => {
        open(); view('依資料夾')
        const sr = screen.getByTestId('group-board:sr')
        expect(texts(sr)).toEqual(['早', '晚'])
        expect(within(sr).getAllByText('Suitcase')).toHaveLength(1)
        fireEvent.click(within(sr).getByText('＋ 無截止日 1 項'))
        expect(texts(sr)).toEqual(['早', '晚', '每天'])
        expect(within(screen.getByTestId('group-folder:f1')).getAllByText('星塵')).toHaveLength(3)
        expect(screen.getByText(/暫緩中 1 項/)).toBeTruthy()
    })

    it('無截止日的開合兩種模式共用', () => {
        open(); view('依資料夾')
        fireEvent.click(screen.getByText('＋ 無截止日 4 項'))
        expect(localStorage.getItem('taskcenter-nodue-collapsed')).toBe('false')
        view('依時間')
        expect(texts(screen.getByTestId('column-noduedate'))).toHaveLength(7)
        fireEvent.click(screen.getByTitle('收起'))
        view('依資料夾')
        expect(screen.getByText('＋ 無截止日 4 項')).toBeTruthy()
    })

    it('依資料夾不能拖曳，依時間可以', () => {
        open({ onMove: vi.fn() })
        const draggable = () => screen.getByText('早').closest('[title="早"]')!.getAttribute('draggable')
        expect(draggable()).toBe('true')
        view('依資料夾')
        expect(draggable()).toBe('false')
    })
})

describe('顯示已完成、搜尋', () => {
    const withDone = [...boards, board('job', '求職板', [{ t: '投遞', checked: true }])]
    const showDone = () => fireEvent.click(screen.getByLabelText('顯示已完成'))
    const search = (v: string) => fireEvent.change(screen.getByPlaceholderText('搜尋待辦、白板…'), { target: { value: v } })

    it('已完成排在每欄最下面一段；只剩已完成的組勾了才出現', () => {
        open({ boards: withDone }); view('依資料夾')
        expect(cols()).not.toContain('group-board:job')
        showDone()
        expect(cols().at(-1)).toBe('group-board:job')
        const sr = screen.getByTestId('group-board:sr')
        expect(within(sr).getByText('已完成 1')).toBeTruthy()
        expect(texts(sr)).toEqual(['早', '晚', '完'])
        const job = screen.getByTestId('group-board:job')
        expect(texts(job)).toEqual(['投遞'])
        expect(within(job).queryByText(/無截止日/)).toBeNull()
        showDone()
        expect(cols()).not.toContain('group-board:job')
    })

    it('搜尋：沒符合的欄藏起來，左邊數字改成符合數、0 的變淡不移除；清掉就恢復', () => {
        open(); view('依資料夾')
        search('星')
        expect(cols()).toEqual(['group-folder:f1'])
        expect(rail().getByTitle('全部').textContent).toBe('全部3')
        expect(rail().getByTitle('遊戲設計').textContent).toBe('遊戲設計3')
        expect(rail().getByTitle('Suitcase').textContent).toBe('Suitcase0')
        expect(rail().getByTitle('Suitcase').style.opacity).toBe('0.45')
        search('')
        expect(rail().getByTitle('Suitcase').textContent).toBe('Suitcase3')
        expect(rail().getByTitle('Suitcase').style.opacity).toBe('1')
    })

    it('依時間搜尋：空的欄照舊顯示，寫「沒有符合」', () => {
        open(); search('早')
        expect(screen.getAllByText('沒有符合')).toHaveLength(3)
    })
})

describe('左側清單', () => {
    it('數字是未完成且沒暫緩的；點了篩選，切換模式後維持，可疊加搜尋', () => {
        open()
        expect(rail().getByTitle('Suitcase').textContent).toBe('Suitcase3')
        expect(rail().getByTitle('全部').textContent).toBe('全部10')
        fireEvent.click(rail().getByTitle('Suitcase'))
        expect(texts()).toEqual(['晚', '早'])
        view('依資料夾')
        expect(cols()).toEqual(['group-board:sr'])
        fireEvent.change(screen.getByPlaceholderText('搜尋待辦、白板…'), { target: { value: '早' } })
        expect(texts()).toEqual(['早'])
        fireEvent.change(screen.getByPlaceholderText('搜尋待辦、白板…'), { target: { value: '沒這個' } })
        expect(screen.getByText('沒有符合的待辦')).toBeTruthy()
    })

    it('選中的組消失時回到「全部」', () => {
        const { rerender } = open()
        fireEvent.click(rail().getByTitle('技術債'))
        rerender(<TaskCenter boards={boards.filter(b => b.id !== 'debt')} onJump={vi.fn()} onClose={vi.fn()} />)
        expect(rail().getByTitle('全部').getAttribute('aria-pressed')).toBe('true')
        expect(texts()).toEqual(['晚', '早'])
    })

    it('模式與清單開合會記住；收合時寫出目前選中的組', () => {
        open(); view('依資料夾')
        fireEvent.click(rail().getByTitle('遊戲設計'))
        fireEvent.click(screen.getByTitle('收合資料夾清單'))
        expect(screen.getByTitle('展開資料夾清單').textContent).toContain('遊戲設計')
        cleanup(); open()
        expect(screen.getByRole('button', { name: '依資料夾' }).getAttribute('aria-pressed')).toBe('true')
        expect(screen.getByTitle('展開資料夾清單').textContent).toContain('全部')
    })
})

describe('已完成項目的截止日標籤', () => {
    it('過期也用「之後」的灰色，沒完成的照舊用逾期色；兩種模式一樣', () => {
        open({ boards: [board('a', '求職', [{ t: '做完', due: '2020-01-01', checked: true }, { t: '沒做', due: '2020-01-02' }])] })
        fireEvent.click(screen.getByRole('checkbox'))
        for (const mode of ['依時間', '依資料夾']) {
            view(mode)
            const tag = (t: string) => within(screen.getByTitle(t)).getByTestId('task-due').style.background
            expect(tag('做完')).toBe('var(--due-later-tag-bg)')
            expect(tag('沒做')).toBe('var(--due-overdue-tag-bg)')
        }
    })
})
