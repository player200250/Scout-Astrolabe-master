// @vitest-environment jsdom
// src/hooks/useInboxCards.test.ts — 把卡搬到別塊白板（手動「移到白板」與 MCP 的 move_card 共用）
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import type { TLEditorSnapshot } from 'tldraw'
import type { BoardRecord } from '../db'
import { useInboxCards } from './useInboxCards'
import { saveBoard } from '../utils/boardDb'
import { emitAppEvent } from '../utils/appEvents'
import { getSnapshotStore } from '../utils/snapshot'

vi.mock('../utils/boardDb', () => ({ saveBoard: vi.fn() }))
vi.mock('../utils/appEvents', () => ({ emitAppEvent: vi.fn() }))
const save = vi.mocked(saveBoard)
const emit = vi.mocked(emitAppEvent)

function snap(ids: string[]): TLEditorSnapshot {
    const store: Record<string, unknown> = {}
    for (const id of ids) store[id] = { typeName: 'shape', id, type: 'card', x: 0, y: 0, props: { type: 'text', text: id, w: 240, h: 180 }, meta: { createdAt: 1 } }
    return { document: { store, schema: {} }, session: {} } as unknown as TLEditorSnapshot
}
const board = (id: string, ids: string[], extra: Partial<BoardRecord> = {}): BoardRecord =>
    ({ id, name: id, snapshot: snap(ids), thumbnail: null, updatedAt: 0, ...extra })

function setup(boards: BoardRecord[]) {
    let state = boards
    const setBoards = vi.fn((f: (prev: BoardRecord[]) => BoardRecord[]) => { state = f(state) })
    const { result } = renderHook(() => useInboxCards({ boards, setBoards: setBoards as never }))
    return { move: result.current.handleMoveCardsToBoard, get: (id: string) => state.find(b => b.id === id)! }
}

describe('handleMoveCardsToBoard', () => {
    beforeEach(() => { save.mockClear(); emit.mockClear() })

    it('搬到一般白板：來源少一張、目標的暫存區多一張，回傳 1', () => {
        const { move, get } = setup([board('inbox', ['shape:a'], { isInbox: true }), board('b', [])])
        expect(move(['shape:a'], 'b', 'inbox')).toBe(1)
        expect(getSnapshotStore(get('inbox').snapshot!)['shape:a']).toBeUndefined()
        const moved = getSnapshotStore(get('b').snapshot!)['shape:a']
        expect(moved.meta).toMatchObject({ createdAt: 1, staged: true, stagedFrom: 'inbox' })
    })

    it('搬回收件匣：不放暫存區（收件匣沒有暫存區面板）', () => {
        const { move, get } = setup([board('inbox', [], { isInbox: true }), board('b', ['shape:a'])])
        expect(move(['shape:a'], 'inbox', 'b')).toBe(1)
        expect(getSnapshotStore(get('inbox').snapshot!)['shape:a'].meta).toEqual({ createdAt: 1 })
    })

    it('目標板不在或在垃圾桶：整個不動（以前會照樣從來源刪掉）', () => {
        const { move } = setup([board('a', ['shape:a']), board('gone', [], { deletedAt: 1 })])
        expect(move(['shape:a'], 'nope', 'a')).toBe(0)
        expect(move(['shape:a'], 'gone', 'a')).toBe(0)
        expect(save).not.toHaveBeenCalled()
        expect(emit).not.toHaveBeenCalled()
    })

    it('clearHistory 只在有要求時帶給兩塊板的 editor', () => {
        const { move } = setup([board('a', ['shape:a', 'shape:b']), board('b', [])])
        move(['shape:a'], 'b', 'a', { clearHistory: true })
        expect(emit).toHaveBeenCalledWith('delete-shape-from-editor', expect.objectContaining({ boardId: 'a', clearHistory: true }))
        expect(emit).toHaveBeenCalledWith('add-staged-shapes-to-editor', expect.objectContaining({ boardId: 'b', clearHistory: true }))
        emit.mockClear()
        move(['shape:b'], 'b', 'a')
        expect(emit).toHaveBeenCalledWith('delete-shape-from-editor', expect.objectContaining({ clearHistory: undefined }))
    })
})
