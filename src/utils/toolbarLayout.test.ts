// src/utils/toolbarLayout.test.ts — 下方工具列：放不下的收進「⋯ 更多」
import { describe, it, expect } from 'vitest'
import { planToolbar } from './toolbarLayout'

const order = ['select', 'text', 'todo', 'link', 'sticky', 'draw', 'snap']
const hide = ['snap', 'sticky', 'link']
const opts = { slot: 38, fixed: 40, more: 38 }
const width = (n: number, more: boolean) => opts.fixed + n * opts.slot + (more ? opts.more : 0)

describe('planToolbar', () => {
    it('放得下就全部留在列上，沒有「更多」', () => {
        expect(planToolbar(order, hide, width(7, false), opts)).toEqual({ visible: order, overflow: [] })
    })

    it('差一點：照 hideOrder 先收，留下的與收起的都維持原順序', () => {
        // 7 顆放不下；收 2 顆＋「更多」＝5 顆＋1 剛好
        const r = planToolbar(order, hide, width(5, true), opts)
        expect(r.overflow).toEqual(['sticky', 'snap'])
        expect(r.visible).toEqual(['select', 'text', 'todo', 'link', 'draw'])
    })

    it('再窄也不收 hideOrder 以外的按鈕（不會因此消失）', () => {
        const r = planToolbar(order, hide, 100, opts)
        expect(r.overflow).toEqual(['link', 'sticky', 'snap'])
        expect(r.visible).toEqual(['select', 'text', 'todo', 'draw'])
        expect([...r.visible, ...r.overflow].sort()).toEqual([...order].sort())
    })

    it('hideOrder 裡有不存在的 key 就略過', () => {
        const r = planToolbar(['a', 'b'], ['zzz', 'b'], width(2, false) - 1, opts)
        expect(r).toEqual({ visible: ['a'], overflow: ['b'] })
    })
})
