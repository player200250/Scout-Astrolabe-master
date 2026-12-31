// @vitest-environment jsdom
// src/utils/mcpTools.test.ts — Claude Code（MCP）讀取工具與參數檢查
import { describe, it, expect } from 'vitest'
import type { TLEditorSnapshot } from 'tldraw'
import type { BoardRecord } from '../db'
import { parseMcpArgs, listBoards, readBoard, searchCards, listTodos, readCard, checkTrashTarget, planJournalWrite, htmlToPlainLines, checkTodoTarget, planCardUpdate, checkMoveTarget, resolveFolder, planRestore, listTrash, MCP_TOOL_NAMES } from './mcpTools'
import { MCP_READ_TOOLS, MCP_WRITE_TOOLS } from '../../mcpRules.js'

function snap(shapes: Record<string, Record<string, unknown>>): TLEditorSnapshot {
    const store: Record<string, unknown> = {}
    for (const [id, props] of Object.entries(shapes)) {
        store[id] = { typeName: 'shape', id, type: 'card', x: 0, y: 0, props }
    }
    return { document: { store, schema: {} }, session: {} } as unknown as TLEditorSnapshot
}

function board(id: string, name: string, shapes: Record<string, Record<string, unknown>> = {}, extra: Partial<BoardRecord> = {}): BoardRecord {
    return { id, name, snapshot: snap(shapes), thumbnail: null, updatedAt: 0, ...extra }
}

const boards: BoardRecord[] = [
    board('inbox', '收件匣', { 'shape:n': { type: 'text', text: '<p>記一筆</p>' } }, { isInbox: true }),
    board('f1', '求職', {}, { isFolder: true }),
    board('b1', '作品集', {
        'shape:t': {
            type: 'todo', text: '', todos: [
                { id: 'a', text: '畫線稿', checked: false, dueDate: '2026-11-01' },
                { id: 'b', text: '上色', checked: false, dueDate: '2026-11-07' },
                { id: 'c', text: '寄履歷', checked: true, dueDate: '2026-10-30' },
                { id: 'd', text: '沒日期', checked: false },
            ],
        },
        'shape:x': { type: 'text', text: '<p>Spine 綁骨筆記</p>', tags: ['spine'] },
    }, { folderId: 'f1' }),
    board('old', '舊板', { 'shape:z': { type: 'text', text: '<p>Spine 舊筆記</p>' } }, { deletedAt: 1 }),
]

describe('工具白名單兩端一致', () => {
    it('主視窗與 main process 的清單相同', () => {
        expect([...MCP_TOOL_NAMES].sort()).toEqual([...MCP_READ_TOOLS, ...MCP_WRITE_TOOLS].sort())
    })
})

describe('parseMcpArgs', () => {
    it('合格參數', () => {
        expect(parseMcpArgs('read_board', { boardId: 'b1' })).toEqual({ tool: 'read_board', boardId: 'b1' })
        expect(parseMcpArgs('list_todos', {})).toEqual({ tool: 'list_todos', filter: 'open' })
        expect(parseMcpArgs('set_todo_due', { boardId: 'b1', cardId: 'shape:t', todoId: 'a', dueDate: null }))
            .toEqual({ tool: 'set_todo_due', boardId: 'b1', cardId: 'shape:t', todoId: 'a', dueDate: null })
    })

    it('不合格回錯誤字串', () => {
        expect(typeof parseMcpArgs('read_board', {})).toBe('string')
        expect(typeof parseMcpArgs('add_to_inbox', { text: '   ' })).toBe('string')
        expect(typeof parseMcpArgs('add_to_inbox', { text: 'x'.repeat(5001) })).toBe('string')
        expect(typeof parseMcpArgs('set_todo_checked', { boardId: 'b1', cardId: 'shape:t', todoId: 'a', checked: 'yes' })).toBe('string')
        expect(typeof parseMcpArgs('set_todo_due', { boardId: 'b1', cardId: 'shape:t', todoId: 'a', dueDate: '11/7' })).toBe('string')
        expect(typeof parseMcpArgs('list_todos', { filter: 'later' })).toBe('string')
        expect(typeof parseMcpArgs('delete_board', {})).toBe('string')
    })
})

describe('listBoards', () => {
    it('不含垃圾桶，標出種類與資料夾', () => {
        const list = listBoards(boards)
        expect(list.map(b => b.id)).toEqual(['inbox', 'f1', 'b1'])
        expect(list.find(b => b.id === 'b1')).toMatchObject({ kind: 'board', folder: '求職', cardCount: 2 })
        expect(list.find(b => b.id === 'inbox')?.kind).toBe('inbox')
    })
})

describe('readBoard', () => {
    it('卡片轉純文字，待辦附 todoId', () => {
        const r = readBoard(boards, 'b1')
        expect(r.ok).toBe(true)
        const cards = (r as { data: { cards: { cardId: string; text: string; todos?: { todoId: string }[] }[] } }).data.cards
        expect(cards.find(c => c.cardId === 'shape:x')?.text).toBe('Spine 綁骨筆記')
        expect(cards.find(c => c.cardId === 'shape:t')?.todos?.map(t => t.todoId)).toEqual(['a', 'b', 'c', 'd'])
    })

    it('垃圾桶裡的板讀不到', () => {
        expect(readBoard(boards, 'old').ok).toBe(false)
    })
})

describe('searchCards', () => {
    it('搜得到內容與標籤，不含垃圾桶', () => {
        const r = searchCards(boards, 'spine')
        expect(r.results.map(x => x.cardId)).toEqual(['shape:x'])
    })
})

describe('listTodos', () => {
    const today = '2026-11-07'
    const ids = (f: Parameters<typeof listTodos>[1]) => listTodos(boards, f, today).items.map(t => t.todoId)

    it('四種篩選', () => {
        expect(ids('overdue')).toEqual(['a'])
        expect(ids('today')).toEqual(['b'])
        expect(ids('open')).toEqual(['a', 'b', 'd'])
        expect(ids('all')).toEqual(['c', 'a', 'b', 'd'])
    })

    it('帶回寫入需要的 id', () => {
        expect(listTodos(boards, 'overdue', today).items[0]).toMatchObject({ boardId: 'b1', cardId: 'shape:t', todoId: 'a', isOverdue: true })
    })
})

describe('新工具的參數檢查（read_card／trash_card／write_journal）', () => {
    it('合格的參數', () => {
        expect(parseMcpArgs('read_card', { boardId: 'b1', cardId: 'shape:x' })).toEqual({ tool: 'read_card', boardId: 'b1', cardId: 'shape:x' })
        expect(parseMcpArgs('trash_card', { boardId: 'b1', cardId: 'shape:x' })).toEqual({ tool: 'trash_card', boardId: 'b1', cardId: 'shape:x' })
        expect(parseMcpArgs('write_journal', { date: '2026-11-26', text: '今天' })).toEqual({ tool: 'write_journal', date: '2026-11-26', text: '今天', mode: null })
        expect(parseMcpArgs('write_journal', { date: '2026-11-26', text: '今天', mode: 'append' })).toMatchObject({ mode: 'append' })
    })

    it('不合格的參數', () => {
        expect(typeof parseMcpArgs('trash_card', { boardId: 'b1' })).toBe('string')
        expect(typeof parseMcpArgs('write_journal', { date: '2026-02-30', text: '今天' })).toBe('string')
        expect(typeof parseMcpArgs('write_journal', { date: '11/26', text: '今天' })).toBe('string')
        expect(typeof parseMcpArgs('write_journal', { date: '2026-11-26', text: '' })).toBe('string')
        expect(typeof parseMcpArgs('write_journal', { date: '2026-11-26', text: '今天', mode: 'overwrite' })).toBe('string')
    })
})

describe('htmlToPlainLines', () => {
    it('段落與 <br> 變換行、解碼 entity', () => {
        expect(htmlToPlainLines('<p>第一段</p><p>a &amp; <strong>b</strong></p><p>x<br>y</p>')).toBe('第一段\na & b\nx\ny')
    })
    it('便利貼的純文字換行保留', () => {
        expect(htmlToPlainLines('一\n二')).toBe('一\n二')
    })
})

describe('readCard', () => {
    const long = '<p>' + '字'.repeat(3000) + '</p><p>結尾</p>'
    const bs = [...boards, board('b2', '長文', {
        'shape:long': { type: 'text', text: long, tags: ['長'] },
    })]

    it('全文不截斷（read_board 會截在 2000 字）、保留換行', () => {
        const r = readCard(bs, 'b2', 'shape:long')
        expect(r.ok).toBe(true)
        const text = (r as { data: { text: string } }).data.text
        expect(text.endsWith('\n結尾')).toBe(true)
        expect(text.length).toBe(3003)
    })

    it('待辦卡附項目', () => {
        const r = readCard(bs, 'b1', 'shape:t') as { ok: true; data: { todos: unknown[] } }
        expect(r.data.todos).toHaveLength(4)
    })

    it('卡片或白板不在、白板在垃圾桶都回錯誤', () => {
        expect(readCard(bs, 'b1', 'shape:nope').ok).toBe(false)
        expect(readCard(bs, 'nope', 'shape:x').ok).toBe(false)
        expect(readCard(bs, 'old', 'shape:z').ok).toBe(false)
    })
})

describe('checkTrashTarget', () => {
    it('存在的卡可以丟；不在或板在垃圾桶不行', () => {
        expect(checkTrashTarget(boards, 'b1', 'shape:x')).toBeNull()
        expect(checkTrashTarget(boards, 'b1', 'shape:nope')).toMatch(/沒有卡片/)
        expect(checkTrashTarget(boards, 'old', 'shape:z')).toMatch(/找不到白板/)
    })
})

describe('planJournalWrite', () => {
    const withJournal = [...boards, board('j', '📔 日誌', {
        'shape:jd': { type: 'journal', journalDate: '2026-11-25', text: '<p>原本的</p>' },
    }, { isJournal: true })]

    it('沒有日誌板回錯誤', () => {
        expect(planJournalWrite(boards, '2026-11-26', '今天', null).ok).toBe(false)
    })

    it('那天沒日記：新建，多行轉成段落', () => {
        expect(planJournalWrite(withJournal, '2026-11-26', '第一行\r\n第二行', null))
            .toEqual({ ok: true, boardId: 'j', shapeId: null, html: '<p>第一行</p><p>第二行</p>' })
    })

    it('那天已有日記又沒給 mode：拒絕，並告訴 Claude 怎麼讀', () => {
        const r = planJournalWrite(withJournal, '2026-11-25', '補寫', null)
        expect(r.ok).toBe(false)
        expect((r as { error: string }).error).toMatch(/shape:jd/)
    })

    it('replace 整篇換掉、append 接在後面', () => {
        expect(planJournalWrite(withJournal, '2026-11-25', '新的', 'replace')).toMatchObject({ shapeId: 'shape:jd', html: '<p>新的</p>' })
        expect(planJournalWrite(withJournal, '2026-11-25', '補寫', 'append')).toMatchObject({ shapeId: 'shape:jd', html: '<p>原本的</p><p>補寫</p>' })
    })
})

describe('add_todo_card／add_todo_item 參數檢查', () => {
    const err = (tool: string, args: unknown) => parseMcpArgs(tool, args) as string

    it('合格：boardId 不給＝收件匣（null），dueDate 不給＝null', () => {
        expect(parseMcpArgs('add_todo_card', { items: [{ text: '線稿' }, { text: '上色', dueDate: '2026-12-05' }] }))
            .toEqual({ tool: 'add_todo_card', boardId: null, title: '', items: [{ text: '線稿', dueDate: null }, { text: '上色', dueDate: '2026-12-05' }] })
        expect(parseMcpArgs('add_todo_card', { boardId: 'b1', title: ' 女主角 ', items: [{ text: 'a', dueDate: null }] }))
            .toMatchObject({ boardId: 'b1', title: '女主角' })
        expect(parseMcpArgs('add_todo_item', { boardId: 'b1', cardId: 'shape:t', text: '寄作品集' }))
            .toEqual({ tool: 'add_todo_item', boardId: 'b1', cardId: 'shape:t', text: '寄作品集', dueDate: null })
    })

    it('items 是空的或超過 50 項', () => {
        expect(err('add_todo_card', {})).toMatch(/items 要是 1–50 項/)
        expect(err('add_todo_card', { items: [] })).toMatch(/items 要是 1–50 項/)
        expect(err('add_todo_card', { items: Array.from({ length: 51 }, () => ({ text: 'x' })) })).toMatch(/items 要是 1–50 項/)
        expect(parseMcpArgs('add_todo_card', { items: Array.from({ length: 50 }, () => ({ text: 'x' })) })).toMatchObject({ tool: 'add_todo_card' })
    })

    it('text 是空的或超過 500 字（兩個工具都擋），訊息指出第幾項', () => {
        expect(err('add_todo_card', { items: [{ text: 'ok' }, { text: '  ' }] })).toMatch(/第 2 項：text 要是 1–500 字/)
        expect(err('add_todo_card', { items: [{ text: 'x'.repeat(501) }] })).toMatch(/第 1 項：text/)
        expect(err('add_todo_item', { boardId: 'b1', cardId: 'shape:t', text: '' })).toMatch(/text 要是 1–500 字/)
        expect(err('add_todo_item', { boardId: 'b1', cardId: 'shape:t', text: 'x'.repeat(501) })).toMatch(/text 要是 1–500 字/)
    })

    it('日期格式錯誤（含不存在的日期）', () => {
        expect(err('add_todo_card', { items: [{ text: 'a', dueDate: '12/05' }] })).toMatch(/第 1 項：dueDate 要是 YYYY-MM-DD/)
        expect(err('add_todo_card', { items: [{ text: 'a', dueDate: '2026-02-30' }] })).toMatch(/dueDate/)
        expect(err('add_todo_item', { boardId: 'b1', cardId: 'shape:t', text: 'a', dueDate: '' })).toMatch(/dueDate 要是 YYYY-MM-DD/)
    })

    it('缺 id、title 太長、boardId 型別錯', () => {
        expect(err('add_todo_item', { boardId: 'b1', text: 'a' })).toMatch(/缺少 boardId／cardId/)
        expect(err('add_todo_card', { title: 'x'.repeat(201), items: [{ text: 'a' }] })).toMatch(/title 最多 200 字/)
        expect(err('add_todo_card', { boardId: 123, items: [{ text: 'a' }] })).toMatch(/boardId/)
    })
})

describe('checkTodoTarget', () => {
    const bs = [...boards,
        board('j', '📔 日誌', {}, { isJournal: true }),
        board('home', '🏠 主頁', {}, { isHome: true }),
    ]
    const errOf = (r: ReturnType<typeof checkTodoTarget>) => (r.ok ? '' : r.error)

    it('null＝收件匣；一般白板可寫', () => {
        expect(checkTodoTarget(bs, null)).toMatchObject({ ok: true, board: { id: 'inbox' } })
        expect(checkTodoTarget(bs, 'b1')).toMatchObject({ ok: true })
        expect(checkTodoTarget(bs, 'b1', 'shape:t')).toMatchObject({ ok: true })
    })

    it('每種錯誤各一句', () => {
        expect(errOf(checkTodoTarget(bs, 'nope'))).toMatch(/找不到白板 nope/)
        expect(errOf(checkTodoTarget(bs, 'old'))).toMatch(/在垃圾桶/)
        expect(errOf(checkTodoTarget(bs, 'j'))).toMatch(/不能寫進日誌白板/)
        expect(errOf(checkTodoTarget(bs, 'home'))).toMatch(/不能寫進主頁/)
        expect(errOf(checkTodoTarget(bs, 'f1'))).toMatch(/是資料夾/)
        expect(errOf(checkTodoTarget(bs, 'b1', 'shape:nope'))).toMatch(/沒有卡片 shape:nope/)
        expect(errOf(checkTodoTarget(bs, 'b1', 'shape:x'))).toMatch(/不是待辦卡/)
        expect(errOf(checkTodoTarget(boards.filter(b => !b.isInbox), null))).toMatch(/找不到收件匣/)
    })
})

describe('到期日空字串對外回 null', () => {
    const bs = [board('b9', '技術債', { 'shape:rc': { type: 'todo', text: '', todos: [{ id: 'rc11', text: 'RC11', checked: true, dueDate: '' }] } })]
    it('read_board、read_card、list_todos 都回 null', () => {
        const rb = readBoard(bs, 'b9') as { data: { cards: { todos: { dueDate: unknown }[] }[] } }
        expect(rb.data.cards[0].todos[0].dueDate).toBeNull()
        const rc = readCard(bs, 'b9', 'shape:rc') as { data: { todos: { dueDate: unknown }[] } }
        expect(rc.data.todos[0].dueDate).toBeNull()
        expect(listTodos(bs, 'all', '2026-12-02').items[0].dueDate).toBeNull()
    })
})

describe('update_card', () => {
    const cards = [board('b', '試玩', {
        'shape:txt': { type: 'text', text: '<p><b>舊</b>內容</p>' },
        'shape:st': { type: 'sticky', text: '第一行' },
        'shape:h': { type: 'heading', text: '舊標題' },
        'shape:td': { type: 'todo', text: '清單', todos: [{ id: 'a', text: '項目', checked: false }] },
        'shape:j': { type: 'journal', text: '<p>日記</p>', journalDate: '2026-12-11' },
        'shape:img': { type: 'image', text: '', image: 'x.png' },
    }), board('gone', '舊板', { 'shape:z': { type: 'text', text: '' } }, { deletedAt: 1 })]

    it('參數：mode 預設 replace、換行統一成 \\n', () => {
        expect(parseMcpArgs('update_card', { boardId: 'b', cardId: 'shape:txt', text: 'a\r\nb' }))
            .toEqual({ tool: 'update_card', boardId: 'b', cardId: 'shape:txt', text: 'a\nb', mode: 'replace' })
        expect(typeof parseMcpArgs('update_card', { boardId: 'b', cardId: 'shape:txt', text: '  ' })).toBe('string')
        expect(typeof parseMcpArgs('update_card', { boardId: 'b', cardId: 'shape:txt', text: 'x'.repeat(5001) })).toBe('string')
        expect(typeof parseMcpArgs('update_card', { boardId: 'b', cardId: 'shape:txt', text: 'x', mode: 'prepend' })).toBe('string')
        expect(typeof parseMcpArgs('update_card', { boardId: 'b', text: 'x' })).toBe('string')
    })

    it('文字卡：純文字轉段落；append 接在原 HTML 後面', () => {
        expect(planCardUpdate(cards, 'b', 'shape:txt', '一\n<二>', 'replace')).toMatchObject({ ok: true, text: '<p>一</p><p>&lt;二&gt;</p>' })
        expect(planCardUpdate(cards, 'b', 'shape:txt', '補', 'append')).toMatchObject({ ok: true, text: '<p><b>舊</b>內容</p><p>補</p>' })
    })

    it('便利貼存純文字、保留換行', () => {
        expect(planCardUpdate(cards, 'b', 'shape:st', '新\n內容', 'replace')).toMatchObject({ ok: true, text: '新\n內容' })
        expect(planCardUpdate(cards, 'b', 'shape:st', '第二行', 'append')).toMatchObject({ ok: true, text: '第一行\n第二行' })
    })

    it('標題卡與待辦卡標題是單行，限 200 字', () => {
        expect(planCardUpdate(cards, 'b', 'shape:h', '新\n標題', 'replace')).toMatchObject({ ok: true, text: '新 標題' })
        expect(planCardUpdate(cards, 'b', 'shape:td', '新清單', 'replace')).toMatchObject({ ok: true, type: 'todo', text: '新清單' })
        expect(planCardUpdate(cards, 'b', 'shape:h', 'x'.repeat(201), 'replace').ok).toBe(false)
    })

    it('日記卡、其他型別、卡或白板不在都回錯誤', () => {
        const err = (r: ReturnType<typeof planCardUpdate>) => r.ok ? '' : r.error
        expect(err(planCardUpdate(cards, 'b', 'shape:j', 'x', 'replace'))).toContain('write_journal')
        expect(err(planCardUpdate(cards, 'b', 'shape:img', 'x', 'replace'))).toContain('image')
        expect(err(planCardUpdate(cards, 'b', 'shape:nope', 'x', 'replace'))).toContain('沒有卡片')
        expect(err(planCardUpdate(cards, 'gone', 'shape:z', 'x', 'replace'))).toContain('找不到白板')
    })
})

describe('move_card', () => {
    const bs = [
        board('inbox', '收件匣', { 'shape:n': { type: 'text', text: '' } }, { isInbox: true }),
        board('b', '作品集', { 'shape:j': { type: 'journal', text: '' }, 'shape:t': { type: 'text', text: '' } }),
        board('f', '求職', {}, { isFolder: true }),
        board('home', '主頁', {}, { isHome: true }),
        board('jr', '日誌', {}, { isJournal: true }),
        board('arc', '舊案', {}, { status: 'archived' }),
        board('gone', '刪掉的', {}, { deletedAt: 1 }),
    ]
    const check = (card: string, from: string, to: string) => checkMoveTarget(bs, card, from, to)

    it('參數：三個 id 都要、來源目標不能相同', () => {
        expect(parseMcpArgs('move_card', { cardId: 'c', fromBoardId: 'a', toBoardId: 'b' })).toEqual({ tool: 'move_card', cardId: 'c', fromBoardId: 'a', toBoardId: 'b' })
        expect(typeof parseMcpArgs('move_card', { cardId: 'c', fromBoardId: 'a' })).toBe('string')
        expect(typeof parseMcpArgs('move_card', { cardId: 'c', fromBoardId: 'a', toBoardId: 'a' })).toBe('string')
    })

    it('收件匣 → 一般白板、一般白板 → 收件匣都可以', () => {
        expect(check('shape:n', 'inbox', 'b')).toBeNull()
        expect(check('shape:t', 'b', 'inbox')).toBeNull()
    })

    it('目標是資料夾、主頁、日誌板、封存、垃圾桶、不存在都擋', () => {
        for (const [to, word] of [['f', '資料夾'], ['home', '主頁'], ['jr', '日誌'], ['arc', '封存'], ['gone', '垃圾桶'], ['nope', '找不到']]) {
            expect(check('shape:n', 'inbox', to)).toContain(word)
        }
    })

    it('來源不在、卡不在、日記卡都擋', () => {
        expect(check('shape:n', 'gone', 'b')).toContain('來源')
        expect(check('shape:x', 'inbox', 'b')).toContain('沒有卡片')
        expect(check('shape:j', 'b', 'inbox')).toContain('日記卡')
    })
})

describe('create_board', () => {
    const bs = [
        board('doc', '專案文件', {}),
        board('fdoc', '專案文件', {}, { isFolder: true }),
        board('f1', '求職', {}, { isFolder: true }),
        board('f2', '求職', {}, { isFolder: true }),
        board('fgone', '舊資料夾', {}, { isFolder: true, deletedAt: 1 }),
    ]

    it('參數：name 必填、最多 100 字；folder 選填', () => {
        expect(parseMcpArgs('create_board', { name: ' 新板 ' })).toEqual({ tool: 'create_board', name: '新板', folder: null })
        expect(parseMcpArgs('create_board', { name: '新板', folder: '求職' })).toEqual({ tool: 'create_board', name: '新板', folder: '求職' })
        expect(typeof parseMcpArgs('create_board', {})).toBe('string')
        expect(typeof parseMcpArgs('create_board', { name: 'x'.repeat(101) })).toBe('string')
        expect(typeof parseMcpArgs('create_board', { name: '新板', folder: 3 })).toBe('string')
    })

    it('資料夾：不給＝null；id 優先；名稱只比資料夾（同名白板不算）', () => {
        expect(resolveFolder(bs, null)).toEqual({ ok: true, folderId: null, folderName: null })
        expect(resolveFolder(bs, 'f2')).toEqual({ ok: true, folderId: 'f2', folderName: '求職' })
        expect(resolveFolder(bs, '專案文件')).toEqual({ ok: true, folderId: 'fdoc', folderName: '專案文件' })
    })

    it('同名資料夾要給 id；找不到不自動建、列出現有資料夾；垃圾桶裡的不算', () => {
        const err = (r: ReturnType<typeof resolveFolder>) => r.ok ? '' : r.error
        expect(err(resolveFolder(bs, '求職'))).toContain('f1、f2')
        expect(err(resolveFolder(bs, '不存在'))).toContain('現有資料夾：專案文件、求職、求職')
        expect(resolveFolder(bs, 'fgone').ok).toBe(false)
        expect(resolveFolder(bs, 'doc').ok).toBe(false)
    })
})

describe('restore_card', () => {
    const bs = [
        board('a', '作品集', { 'shape:here': { type: 'text', text: '' } }),
        board('gone', '舊板', {}, { deletedAt: 1 }),
    ]
    const rec = (id: string, shapeId: string, boardId: string, deletedAt: number, boardName = boardId) => ({ id, shapeId, boardId, boardName, deletedAt })
    const trashed = [
        rec('r1', 'shape:x', 'a', 100),
        rec('r2', 'shape:x', 'a', 200),
        rec('r3', 'shape:y', 'gone', 100),
        rec('r4', 'shape:z', 'vanished', 100, '消失的板'),
        rec('r5', 'shape:here', 'a', 100),
    ]
    const err = (r: ReturnType<typeof planRestore>) => r.ok ? '' : r.error

    it('參數：cardId 必填、boardId 選填', () => {
        expect(parseMcpArgs('restore_card', { cardId: 'shape:x' })).toEqual({ tool: 'restore_card', cardId: 'shape:x', boardId: null })
        expect(typeof parseMcpArgs('restore_card', {})).toBe('string')
        expect(typeof parseMcpArgs('restore_card', { cardId: 'shape:x', boardId: 5 })).toBe('string')
    })

    it('丟過兩次取最新那筆，回原白板', () => {
        expect(planRestore(bs, trashed, 'shape:x', null)).toEqual({ ok: true, recordId: 'r2', boardId: 'a', boardName: '作品集' })
        expect(planRestore(bs, trashed, 'shape:x', 'a')).toMatchObject({ ok: true, recordId: 'r2' })
    })

    it('垃圾桶裡沒有、boardId 對不上、原白板在垃圾桶或不存在、卡已在板上都拒絕', () => {
        expect(err(planRestore(bs, trashed, 'shape:nope', null))).toContain('垃圾桶裡沒有')
        expect(err(planRestore(bs, trashed, 'shape:x', 'other'))).toContain('垃圾桶裡沒有')
        expect(err(planRestore(bs, trashed, 'shape:y', null))).toContain('先從垃圾桶還原白板')
        expect(err(planRestore(bs, trashed, 'shape:z', null))).toContain('消失的板')
        expect(err(planRestore(bs, trashed, 'shape:here', null))).toContain('已經在白板')
    })
})

describe('view_board', () => {
    it('參數：region 可不給；給了要四個合理的數字', () => {
        expect(parseMcpArgs('view_board', { boardId: 'a' })).toEqual({ tool: 'view_board', boardId: 'a', region: null })
        const region = { x: -10, y: 0, w: 100, h: 50 }
        expect(parseMcpArgs('view_board', { boardId: 'a', region })).toEqual({ tool: 'view_board', boardId: 'a', region })
        for (const bad of [{}, { ...region, w: 0 }, { ...region, x: '1' }, { ...region, h: Infinity }, 'all', 5]) {
            expect(typeof parseMcpArgs('view_board', { boardId: 'a', region: bad })).toBe('string')
        }
        expect(typeof parseMcpArgs('view_board', {})).toBe('string')
    })

    it('read_board：有畫筆筆跡才提醒', () => {
        const b = board('d', '手寫', { 'shape:k': { type: 'text', text: '' } })
        expect((readBoard([b], 'd') as { data: object }).data).not.toHaveProperty('drawings')
        const store = (b.snapshot as unknown as { document: { store: Record<string, unknown> } }).document.store
        store['shape:p'] = { typeName: 'shape', id: 'shape:p', type: 'draw', props: {} }
        expect(readBoard([b], 'd')).toMatchObject({ data: { drawings: { strokes: 1 } } })
    })
})

describe('list_trash', () => {
    const bs = [
        board('a', '作品集', { 'shape:here': { type: 'text', text: '' } }),
        board('gone', '舊板', { 'shape:k': { type: 'text', text: '' } }, { deletedAt: 500 }),
    ]
    const rec = (id: string, shapeId: string, boardId: string, deletedAt: number) =>
        ({ id, shapeId, boardId, boardName: boardId, deletedAt, type: 'text', preview: `預覽 ${id}` })
    const trashed = [
        rec('r1', 'shape:x', 'a', 100),
        rec('r2', 'shape:x', 'a', 200),
        rec('r3', 'shape:y', 'gone', 300),
        rec('r4', 'shape:here', 'a', 50),
    ]

    it('參數：不用給', () => {
        expect(parseMcpArgs('list_trash', {})).toEqual({ tool: 'list_trash' })
    })

    it('最新的在前，canRestore 跟 restore_card 一致，附原因', () => {
        const r = listTrash(bs, trashed)
        expect(r.cards.map(c => c.cardId)).toEqual(['shape:y', 'shape:x', 'shape:x', 'shape:here'])
        expect(r.cards.map(c => c.canRestore)).toEqual([false, true, false, false])
        expect(r.cards[0].reason).toContain('先從垃圾桶還原白板')
        expect(r.cards[1].reason).toBeUndefined()
        expect(r.cards[2].reason).toContain('較新的那筆')
        expect(r.cards[3].reason).toContain('已經在白板')
        expect(r.cards[1]).toMatchObject({ boardId: 'a', type: 'text', preview: '預覽 r2', deletedAt: new Date(200).toISOString() })
        expect(Date.parse(r.cards[1].expiresAt)).toBe(200 + 14 * 86400000)
    })

    it('超過上限截斷並標示；也列出垃圾桶裡的白板', () => {
        const r = listTrash(bs, trashed, 2)
        expect(r.cards).toHaveLength(2)
        expect(r).toMatchObject({ cardTotal: 4, truncated: true })
        expect(r.boards).toEqual([{ boardId: 'gone', name: '舊板', kind: 'board', cardCount: 1, deletedAt: new Date(500).toISOString() }])
    })
})
