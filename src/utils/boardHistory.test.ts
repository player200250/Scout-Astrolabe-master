// @vitest-environment jsdom
// src/utils/boardHistory.test.ts — 用真的 tldraw Editor 驗「復原不會退回編輯中」
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { Editor, Rectangle2d, ShapeUtil, createShapeId, createTLStore, defaultBindingUtils, defaultShapeUtils, defaultTools } from 'tldraw'
import type { TLBaseShape } from 'tldraw'
import { stepHistory } from './boardHistory'

type Card = TLBaseShape<'card', { text: string; state: string }>
class CardUtil extends ShapeUtil<Card> {
    static override type = 'card' as const
    override getDefaultProps() { return { text: '原本', state: 'idle' } }
    override getGeometry() { return new Rectangle2d({ width: 10, height: 10, isFilled: true }) }
    override component() { return null }
    override indicator() { return null }
}

const id = createShapeId('a')
let editor: Editor
const props = () => editor.getShape<Card>(id)!.props
const patch = (p: Partial<Card['props']>) => editor.updateShape<Card>({ id, type: 'card', props: p })
/** 雙擊進編輯 → 打字 → 點外面離開；每次點擊都會留一個復原點 */
const edit = (text: string) => {
    editor.markHistoryStoppingPoint()
    patch({ state: 'editing' })
    patch({ text })
    editor.markHistoryStoppingPoint()
    patch({ state: 'idle' })
}

beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({
        matches: false, media: q, onchange: null,
        addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
    const shapeUtils = [...defaultShapeUtils, CardUtil]
    const bindingUtils = defaultBindingUtils
    editor = new Editor({ store: createTLStore({ shapeUtils, bindingUtils }), shapeUtils, bindingUtils, tools: defaultTools, getContainer: () => document.body })
    editor.createShape<Card>({ id, type: 'card' })
    editor.clearHistory()
})
afterEach(() => editor.dispose())

describe('stepHistory', () => {
    it('按一次復原整段編輯，不會停在編輯中；重做也是', () => {
        edit('改過')
        stepHistory(editor, 'undo')
        expect(props()).toEqual({ text: '原本', state: 'idle' })
        stepHistory(editor, 'redo')
        expect(props()).toEqual({ text: '改過', state: 'idle' })
    })

    it('編輯兩次：一次退一段', () => {
        edit('一')
        edit('二')
        stepHistory(editor, 'undo')
        expect(props().text).toBe('一')
        stepHistory(editor, 'undo')
        expect(props().text).toBe('原本')
    })

    it('一般動作一次只退一步', () => {
        for (const x of [10, 20]) { editor.markHistoryStoppingPoint(); editor.updateShape({ id, type: 'card', x }) }
        stepHistory(editor, 'undo')
        expect(editor.getShape(id)!.x).toBe(10)
    })

    it('紀錄到底還停在編輯中就關掉', () => {
        editor.run(() => patch({ state: 'editing' }), { history: 'ignore' })
        editor.markHistoryStoppingPoint()
        patch({ state: 'idle' })
        stepHistory(editor, 'undo')
        expect(props().state).toBe('idle')
    })
})
