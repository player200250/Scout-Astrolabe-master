import { describe, it, expect } from 'vitest'
import { fitImageCard, layoutImageGrid } from './imageCardSize'

describe('fitImageCard', () => {
    it('橫式圖寬 280、照比例給高', () => expect(fitImageCard(900, 500)).toEqual({ w: 280, h: 156 }))
    it('直式圖高最多 420、不裁切', () => expect(fitImageCard(400, 900)).toEqual({ w: 187, h: 420 }))
    it('極端長條圖有最小寬高', () => {
        expect(fitImageCard(100, 5000).w).toBe(150)
        expect(fitImageCard(5000, 100).h).toBe(80)
    })
    it('讀不到尺寸用 280×200', () => expect(fitImageCard(0, 0)).toEqual({ w: 280, h: 200 }))
})

describe('layoutImageGrid', () => {
    it('行高跟著那一行最高的圖，下一行不會疊到', () => {
        const g = layoutImageGrid([{ w: 280, h: 100 }, { w: 187, h: 420 }, { w: 280, h: 100 }, { w: 280, h: 100 }, { w: 280, h: 150 }])
        expect(g.positions[4]).toEqual({ x: 0, y: 440 })
        expect(g).toMatchObject({ w: 1180, h: 590 })
    })
})
