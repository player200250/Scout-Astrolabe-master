import { describe, it, expect } from 'vitest'
import { grownHeight, shrunkHeight } from './todoCardHeight'

describe('grownHeight（待辦卡依內容長高）', () => {
    it('內容超出可視區：長高超出的量', () => {
        expect(grownHeight(500, 200, 300)).toBe(600)
    })
    it('內容裝得下（含 1px 量測誤差）：不改', () => {
        expect(grownHeight(200, 200, 300)).toBeNull()
        expect(grownHeight(201, 200, 300)).toBeNull()
        expect(grownHeight(100, 200, 300)).toBeNull() // 不縮：手動拉高的保留
    })
    it('畫面外被剔除（可視區 0）：不改', () => {
        expect(grownHeight(500, 0, 300)).toBeNull()
    })
    it('有上限，到頂後不再長', () => {
        expect(grownHeight(99999, 100, 300)).toBe(6000)
        expect(grownHeight(99999, 100, 6000)).toBeNull()
    })
})

describe('shrunkHeight（離開編輯收回）', () => {
    it('有多餘空白：收回，但不低於進入編輯前的高度', () => {
        expect(shrunkHeight(300, 500, 900, 400)).toBe(700)
        expect(shrunkHeight(100, 800, 900, 400)).toBe(400)
    })
    it('剛好或不夠：不改', () => {
        expect(shrunkHeight(500, 500, 900, 400)).toBeNull()
        expect(shrunkHeight(600, 500, 900, 400)).toBeNull()
    })
    it('已經在下限：不改；畫面外：不改', () => {
        expect(shrunkHeight(100, 800, 400, 400)).toBeNull()
        expect(shrunkHeight(100, 0, 900, 400)).toBeNull()
    })
})
