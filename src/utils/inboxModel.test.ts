// @vitest-environment jsdom
// src/utils/inboxModel.test.ts — 收件匣新版（開發 5 第一期）的純函式
import { describe, it, expect } from 'vitest'
import type { TLEditorSnapshot } from 'tldraw'
import {
    buildInboxView, inboxActiveCount, inboxSourceOf, snoozeDate, addDays, isBlankNewCard,
    propsFingerprint, checkMovedCard, splitBracketPrefix, clipTitle, classifyPaste, classifyDropFile, inboxLines, NEW_SWATCH_HEX,
} from './inboxModel'

const TODAY = '2026-12-26' // 週六

function localMs(dateStr: string, hh = 12): number {
    const [y, m, d] = dateStr.split('-').map(Number)
    return new Date(y, m - 1, d, hh, 0, 0).getTime()
}

type ShapeSpec = { id: string; index: string; props: Record<string, unknown>; meta?: Record<string, unknown>; type?: string }
function snap(shapes: ShapeSpec[]): TLEditorSnapshot {
    const store: Record<string, unknown> = {}
    for (const s of shapes) store[s.id] = { typeName: 'shape', type: s.type ?? 'card', id: s.id, index: s.index, props: s.props, meta: s.meta ?? {} }
    return { document: { store, schema: {} }, session: {} } as unknown as TLEditorSnapshot
}
const text = (t: string) => ({ type: 'text', text: `<p>${t}</p>` })

describe('buildInboxView', () => {
    const s = snap([
        { id: 'shape:old', index: 'a1', props: text('很舊的卡'), meta: {} },
        { id: 'shape:y', index: 'a2', props: text('昨天的卡'), meta: { createdAt: localMs('2026-12-25') } },
        { id: 'shape:t1', index: 'a3', props: text('今天早上'), meta: { createdAt: localMs(TODAY, 9) } },
        { id: 'shape:t2', index: 'a4', props: text('今天下午'), meta: { createdAt: localMs(TODAY, 15) } },
        { id: 'shape:due', index: 'a5', props: text('延後到今天'), meta: { createdAt: localMs('2026-12-20'), inboxSnoozeUntil: TODAY } },
        { id: 'shape:later', index: 'a6', props: text('延後到下週'), meta: { createdAt: localMs('2026-12-20'), inboxSnoozeUntil: '2026-12-28' } },
        { id: 'shape:done', index: 'a7', props: { type: 'todo', text: '', todos: [] }, meta: { inboxDoneAt: 1 } },
        { id: 'shape:claude', index: 'a8', props: text('【給 Claude Code】規格'), meta: { createdAt: localMs('2026-12-24') } },
        { id: 'shape:arrow', index: 'a9', type: 'arrow', props: {} },
    ])

    it('延後到期在最上面，再來今天、較早；組內新的在上面', () => {
        const v = buildInboxView(s, TODAY)
        expect(v.items.map(i => i.shapeId)).toEqual(['shape:due', 'shape:t2', 'shape:t1', 'shape:y', 'shape:claude', 'shape:old'])
        expect(v.items.map(i => i.group)).toEqual(['due', 'today', 'today', 'earlier', 'earlier', 'earlier'])
    })

    it('延後中另外列、已轉成任務的不列；非卡片的東西只計數不顯示', () => {
        const v = buildInboxView(s, TODAY)
        expect(v.snoozed.map(i => i.shapeId)).toEqual(['shape:later'])
        expect(v.items.some(i => i.shapeId === 'shape:done')).toBe(false)
        expect(v.nonCardCount).toBe(1)
    })

    it('篩選我的／Claude 放的', () => {
        expect(buildInboxView(s, TODAY, 'claude').items.map(i => i.shapeId)).toEqual(['shape:claude'])
        expect(buildInboxView(s, TODAY, 'me').items).toHaveLength(5)
    })

    it('側邊欄數字不含延後中、已轉成任務的', () => {
        expect(inboxActiveCount(s, TODAY)).toBe(6)
    })

    it('保留次數讀 meta', () => {
        const v = buildInboxView(snap([{ id: 'shape:k', index: 'a1', props: text('x'), meta: { inboxKeepCount: 4 } }]), TODAY)
        expect(v.items[0].keepCount).toBe(4)
    })
})

describe('inboxSourceOf', () => {
    it('meta 記了就照 meta；沒記看開頭', () => {
        expect(inboxSourceOf(text('隨手記'), { source: 'claude' })).toBe('claude')
        for (const p of ['【給 Claude 桌面版】a', '【給 Claude Code】a', '【驗收結果】a', '【回覆】a', '【問題】a', '【MCP 功能檢查】a']) {
            expect(inboxSourceOf(text(p), {})).toBe('claude')
        }
        expect(inboxSourceOf(text('書本需要整理'), {})).toBe('me')
        expect(inboxSourceOf(text('今天想到【問題】'), {})).toBe('me')
    })
})

describe('snoozeDate', () => {
    it('明天、下週一、週六（今天週六＝下週六）', () => {
        expect(snoozeDate('tomorrow', TODAY)).toBe('2026-12-27')
        expect(snoozeDate('nextMonday', TODAY)).toBe('2026-12-28')
        expect(snoozeDate('saturday', TODAY)).toBe('2027-01-02')
        expect(snoozeDate('saturday', '2026-12-24')).toBe('2026-12-26') // 週四 → 這週六
        expect(snoozeDate('nextMonday', '2026-12-28')).toBe('2027-01-04') // 週一 → 下週一
        expect(snoozeDate('nextMonday', '2026-12-27')).toBe('2026-12-28') // 週日 → 明天就是週一
    })
    it('addDays 跨月跨年', () => {
        expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
        expect(addDays('2027-03-01', -1)).toBe('2027-02-28')
    })
})

describe('isBlankNewCard', () => {
    it('沒填的新卡算空', () => {
        expect(isBlankNewCard({ type: 'text', text: '<p></p>' })).toBe(true)
        expect(isBlankNewCard({ type: 'todo', text: '', todos: [{ text: '' }] })).toBe(true)
        expect(isBlankNewCard({ type: 'link', url: '' })).toBe(true)
        expect(isBlankNewCard({ type: 'table', tableData: [{ cells: [{ content: '欄位 1' }] }, { cells: [{ content: '' }] }] })).toBe(true)
        expect(isBlankNewCard({ type: 'color', swatches: [{ hex: NEW_SWATCH_HEX, name: '' }] })).toBe(true)
    })
    it('有填就不是；圖片、檔案永遠不是', () => {
        expect(isBlankNewCard({ type: 'text', text: '<p>a</p>' })).toBe(false)
        expect(isBlankNewCard({ type: 'todo', text: '', todos: [{ text: '買牛奶' }] })).toBe(false)
        expect(isBlankNewCard({ type: 'table', tableData: [{ cells: [] }, { cells: [{ content: 'x' }] }] })).toBe(false)
        expect(isBlankNewCard({ type: 'color', swatches: [{ hex: '#000000', name: '' }] })).toBe(false)
        expect(isBlankNewCard({ type: 'image' })).toBe(false)
        expect(isBlankNewCard({ type: 'file' })).toBe(false)
    })
})

describe('checkMovedCard', () => {
    const props = { type: 'text', text: '<p>a</p>', w: 240, h: 180 }
    const fp = propsFingerprint(props)
    it('沒動過＝ok；尺寸變了不算改過', () => {
        expect(checkMovedCard({ id: 'x', props: { ...props, h: 400 }, meta: { staged: true } }, fp)).toBe('ok')
    })
    it('不在了、已放上白板、內容改過', () => {
        expect(checkMovedCard(undefined, fp)).toBe('missing')
        expect(checkMovedCard({ id: 'x', props, meta: { staged: false } }, fp)).toBe('placed')
        expect(checkMovedCard({ id: 'x', props: { ...props, text: '<p>b</p>' }, meta: { staged: true } }, fp)).toBe('changed')
    })
})

describe('貼上與拖進來的分類', () => {
    it('classifyPaste', () => {
        expect(classifyPaste(true, '')).toBe('image')
        expect(classifyPaste(false, 'https://example.com/a?b=1')).toBe('url')
        expect(classifyPaste(false, 'www.example.com')).toBe('url')
        expect(classifyPaste(false, '看 https://example.com 這個')).toBe('text')
        expect(classifyPaste(false, '  ')).toBe('none')
    })
    it('classifyDropFile', () => {
        expect(classifyDropFile('a.PNG', '')).toBe('image')
        expect(classifyDropFile('a.jpg', 'image/jpeg')).toBe('image')
        expect(classifyDropFile('notes.md', 'text/markdown')).toBe('markdown')
        expect(classifyDropFile('report.pdf', 'application/pdf')).toBe('file')
    })
})

describe('inboxLines', () => {
    it('文字卡：第一段當標題、後面當預覽，不從句子中間切', () => {
        const html = '<p>【給 Claude Code】側邊欄精簡規格（Claude 桌面版，使用者已拍板，2026-12-16）很長很長很長很長很長很長的標題</p><p></p><p>預覽：https://claude.ai/x</p><p>第二段</p>'
        expect(inboxLines({ type: 'text', text: html })).toEqual({
            title: '【給 Claude Code】側邊欄精簡規格（Claude 桌面版，使用者已拍板，2026-12-16）很長很長很長很長很長很長的標題',
            preview: '預覽：https://claude.ai/x 第二段',
        })
        expect(inboxLines({ type: 'text', text: '<p></p>' }).title).toBe('（空白）')
    })
    it('待辦卡：有標題用標題，沒有用第一項', () => {
        expect(inboxLines({ type: 'todo', text: '', todos: [{ text: '買牛奶', checked: false }] }).title).toBe('買牛奶')
        expect(inboxLines({ type: 'todo', text: '週末', todos: [{ text: '買牛奶', checked: true }] })).toEqual({ title: '週末', preview: '待辦 1/1 · 買牛奶' })
    })
    it('連結卡：有標題顯示標題＋網址', () => {
        expect(inboxLines({ type: 'link', title: 'Claude', url: 'https://claude.ai' })).toEqual({ title: 'Claude', preview: 'https://claude.ai' })
    })
})

describe('splitBracketPrefix／clipTitle', () => {
    it('【】開頭拆成藍色小字＋標題；只有【】時不拆', () => {
        expect(splitBracketPrefix('【給 Claude Code】收件匣重新設計（第一期）')).toEqual({ tag: '給 Claude Code', rest: '收件匣重新設計（第一期）' })
        expect(splitBracketPrefix('【驗收結果】')).toEqual({ tag: null, rest: '【驗收結果】' })
        expect(splitBracketPrefix('書本需要整理')).toEqual({ tag: null, rest: '書本需要整理' })
    })
    it('超過 60 字截斷加 …', () => {
        expect(clipTitle('字'.repeat(61))).toBe('字'.repeat(60) + '…')
        expect(clipTitle('字'.repeat(60))).toBe('字'.repeat(60))
    })
})
