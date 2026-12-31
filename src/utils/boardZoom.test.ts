import { describe, it, expect } from 'vitest'
import { nextZoom, fitCamera, boardInsets } from './boardZoom'

describe('nextZoom', () => {
    it('100% 上下一階是 125%／75%', () => {
        expect(nextZoom(1, 1)).toBe(1.25)
        expect(nextZoom(1, -1)).toBe(0.75)
    })
    it('停在 89% 時不會跳過 100%', () => {
        expect(nextZoom(0.89, 1)).toBe(1)
        expect(nextZoom(0.89, -1)).toBe(0.75)
    })
    it('看全部後比 50% 小：縮小不動、放大回 50%', () => {
        expect(nextZoom(0.3, -1)).toBe(0.3)
        expect(nextZoom(0.3, 1)).toBe(0.5)
    })
    it('到頂到底就停住', () => {
        expect(nextZoom(8, 1)).toBe(8)
        expect(nextZoom(0.5, -1)).toBe(0.5)
    })
})

describe('fitCamera', () => {
    const vp = { w: 1700, h: 1000 }
    const onScreen = (b: { x: number; y: number; w: number; h: number }, c: { x: number; y: number; z: number }) =>
        ({ l: (b.x + c.x) * c.z, t: (b.y + c.y) * c.z, r: (b.x + b.w + c.x) * c.z, b: (b.y + b.h + c.y) * c.z })
    it.each([[272, { x: -300, y: 50, w: 3000, h: 900 }], [44, { x: 0, y: 0, w: 500, h: 5000 }]])('暫存區寬 %i：四邊都不被蓋住', (staging, b) => {
        const s = onScreen(b, fitCamera(b, vp, boardInsets(staging)))
        expect(s.l).toBeGreaterThanOrEqual(staging)
        expect(s.r).toBeLessThanOrEqual(vp.w)
        expect(s.t).toBeGreaterThanOrEqual(50)
        expect(s.b).toBeLessThanOrEqual(vp.h - 130)
    })
    it('卡片很少時不放大超過 100%', () => expect(fitCamera({ x: 0, y: 0, w: 100, h: 100 }, vp, boardInsets(0)).z).toBe(1))
})
