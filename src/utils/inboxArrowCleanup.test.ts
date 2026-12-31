// src/utils/inboxArrowCleanup.test.ts
import { describe, it, expect } from 'vitest'
import { findInboxArrowToRemove, INBOX_ARROW_ID, INBOX_ARROW_FROM, INBOX_ARROW_TO } from './inboxArrowCleanup'

const card = (id: string) => ({ id, typeName: 'shape', type: 'card' })
const arrow = (id = INBOX_ARROW_ID) => ({ id, typeName: 'shape', type: 'arrow' })
const bind = (terminal: string, toId: string, fromId = INBOX_ARROW_ID) => ({ id: `binding:${terminal}`, typeName: 'binding', fromId, toId, props: { terminal } })
const good = () => [card(INBOX_ARROW_FROM), card(INBOX_ARROW_TO), card('shape:other'), arrow(), bind('start', INBOX_ARROW_FROM), bind('end', INBOX_ARROW_TO)]

describe('findInboxArrowToRemove', () => {
    it('條件全對：刪那個箭頭', () => {
        expect(findInboxArrowToRemove(good())).toEqual({ ok: true, arrowId: INBOX_ARROW_ID })
    })
    it('已經沒有箭頭：不做事', () => {
        expect(findInboxArrowToRemove([card(INBOX_ARROW_FROM)])).toEqual({ ok: false, reason: 'none' })
    })
    it('箭頭不只一個、id 不同、連的卡不對、卡不在：都不刪', () => {
        expect(findInboxArrowToRemove([...good(), arrow('shape:another')]).ok).toBe(false)
        expect(findInboxArrowToRemove([card(INBOX_ARROW_FROM), card(INBOX_ARROW_TO), arrow('shape:x')]).ok).toBe(false)
        expect(findInboxArrowToRemove([card(INBOX_ARROW_FROM), card(INBOX_ARROW_TO), arrow(), bind('start', INBOX_ARROW_TO), bind('end', INBOX_ARROW_FROM)]).ok).toBe(false)
        expect(findInboxArrowToRemove([card(INBOX_ARROW_FROM), arrow(), bind('start', INBOX_ARROW_FROM), bind('end', INBOX_ARROW_TO)]).ok).toBe(false)
        expect(findInboxArrowToRemove([card(INBOX_ARROW_FROM), card(INBOX_ARROW_TO), arrow(), bind('start', INBOX_ARROW_FROM)]).ok).toBe(false)
    })
})
