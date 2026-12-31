// @vitest-environment jsdom
// src/components/card-shape/sub-components/TodoContent.test.tsx
//
// 待辦卡改到一半離開，字不能不見（2026-12-31：v1.15.1、v1.16.0 都會掉）。
// 3 種輸入 × 4 種離開方式。編輯狀態由 Host 管，結束編輯時輸入框真的會卸載，跟白板一樣。
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react'
import type { TLEditorSnapshot } from 'tldraw'
import type { TLCardShape } from '../type/CardShape'
import { useBoardAutosave } from '../../../hooks/useBoardAutosave'

type Props = { type: string; text: string; color: string; h: number; todos: { id: string; text: string; checked: boolean }[] }
const h = vi.hoisted(() => ({ editor: null as unknown }))
vi.mock('tldraw', () => ({ useEditor: () => h.editor }))
vi.mock('@tldraw/editor', () => ({ useIsDarkMode: () => false }))
import { TodoContent } from './TodoContent'

function fakeEditor() {
    const listeners = new Set<() => void>()
    let shape = { id: 'shape:t', type: 'card', props: { type: 'todo', text: '標題', color: 'none', h: 200, todos: [{ id: 'a', text: '買牛奶', checked: false }] } as Props }
    return {
        store: { listen: (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb) } } },
        getShape: () => shape,
        updateShape: (p: { props: Partial<Props> }) => { shape = { ...shape, props: { ...shape.props, ...p.props } }; requestAnimationFrame(() => listeners.forEach(l => l())) }, // tldraw 的通知也是晚一個 rAF
        run: (fn: () => void) => fn(),
        getEditingShapeId: () => null,
        setEditingShape: () => {},
        props: () => shape.props,
    }
}
type Fake = ReturnType<typeof fakeEditor>

// flushSync：真實瀏覽器裡使用者點外面時，原生 focusout 一跑完輸入框就卸載了（React 的 onBlur 來不及）
function Card({ editor }: { editor: Fake }) {
    const [editing, setEditing] = useState(true)
    return (
        <div data-shape-type="card">
            <TodoContent shape={editor.getShape() as unknown as TLCardShape} isEditing={editing} exitEdit={() => flushSync(() => setEditing(false))} />
        </div>
    )
}
type SaveProps = { editor: Fake; onSave: (s: TLEditorSnapshot) => void }
function Autosave({ editor, onSave }: SaveProps) {
    useBoardAutosave({ store: editor.store, boardId: 'A', getSnapshot: () => editor.props() as unknown as TLEditorSnapshot, onSave })
    return null
}
/** 存檔 hook 和卡片誰先收尾都要存得到，兩種順序都測 */
function Board({ saveFirst, ...p }: SaveProps & { saveFirst: boolean }) {
    return createPortal(<>{saveFirst && <Autosave {...p} />}<Card editor={p.editor} />{!saveFirst && <Autosave {...p} />}</>, document.body)
}

const FIELDS = {
    舊項目: { find: () => screen.getByDisplayValue('買牛奶'), read: (p: Props) => p.todos[0].text },
    標題: { find: () => screen.getByDisplayValue('標題'), read: (p: Props) => p.text },
    新項目: { find: () => screen.getByPlaceholderText('新增項目...'), read: (p: Props) => p.todos[1]?.text },
}

describe.each([['存檔先收尾', true], ['卡片先收尾', false]])('TodoContent — 改到一半離開（%s）', (_name, saveFirst) => {
    let editor: Fake
    let onSave: ReturnType<typeof vi.fn<(s: TLEditorSnapshot) => void>>
    let unmount: () => void
    const start = (field: keyof typeof FIELDS) => {
        const el = FIELDS[field].find() as HTMLInputElement
        act(() => el.focus())
        fireEvent.change(el, { target: { value: '改過' } })
        return el
    }
    const lastSaved = () => onSave.mock.calls.at(-1)?.[0] as unknown as Props

    beforeEach(() => {
        editor = fakeEditor()
        h.editor = editor
        onSave = vi.fn()
        unmount = render(<Board saveFirst={saveFirst} editor={editor} onSave={onSave} />).unmount
    })
    afterEach(cleanup)

    for (const field of Object.keys(FIELDS) as (keyof typeof FIELDS)[]) {
        const { read } = FIELDS[field]

        it(`${field}：點空白處`, () => {
            const el = start(field)
            act(() => el.blur())
            expect(read(editor.props())).toBe('改過')
            expect(screen.queryByPlaceholderText('新增項目...')).toBeNull() // 真的結束編輯了
        })

        it(`${field}：按 Enter`, () => {
            fireEvent.keyDown(start(field), { key: 'Enter' })
            expect(read(editor.props())).toBe('改過')
        })

        it(`${field}：點側邊欄切走（先失焦再卸載）`, () => {
            const el = start(field)
            act(() => el.blur())
            unmount()
            expect(read(lastSaved())).toBe('改過')
        })

        it(`${field}：快捷鍵切走（沒有失焦直接卸載）`, () => {
            start(field)
            unmount()
            expect(read(lastSaved())).toBe('改過')
            expect(editor.props().todos.length).toBe(field === '新項目' ? 2 : 1) // 不會重複加
        })
    }

    it('視窗只是藏起來時，打到一半的新項目不會自己送出', () => {
        start('新項目')
        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
        document.dispatchEvent(new Event('visibilitychange'))
        Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
        expect(editor.props().todos).toHaveLength(1)
    })

    it('關閉視窗時，打到一半的新項目會存下來', () => {
        start('新項目')
        window.dispatchEvent(new Event('pagehide'))
        expect(read新(lastSaved())).toBe('改過')
    })

    it('貼上的換行收成空白', () => {
        fireEvent.change(FIELDS.舊項目.find(), { target: { value: '一\n二' } })
        expect(editor.props().todos[0].text).toBe('一 二')
    })
})
const read新 = FIELDS.新項目.read
