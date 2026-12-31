// src/utils/imageCardSize.ts
//
// 圖片卡新增時照圖片比例給大小；原本一律 280×200，直式圖上下會被裁掉（2026-12-31）。

export interface CardSize { w: number; h: number }

export const IMAGE_CARD_WIDTH = 280
const MAX_HEIGHT = 420
/** 右上角四顆按鈕要放得下 */
const MIN_WIDTH = 150
const MIN_HEIGHT = 80
const FALLBACK: CardSize = { w: IMAGE_CARD_WIDTH, h: 200 }

/** 寬 280、高最多 420，保持比例；極端長條圖受最小寬高限制，會裁掉一些 */
export function fitImageCard(naturalW: number, naturalH: number): CardSize {
    if (!(naturalW > 0) || !(naturalH > 0)) return FALLBACK
    const scale = Math.min(IMAGE_CARD_WIDTH / naturalW, MAX_HEIGHT / naturalH)
    return {
        w: Math.max(MIN_WIDTH, Math.round(naturalW * scale)),
        h: Math.max(MIN_HEIGHT, Math.round(naturalH * scale)),
    }
}

/** 讀圖片（data URL 或網址）的比例算卡片大小；讀不到或太久就用 280×200 */
export function imageCardSize(src: string): Promise<CardSize> {
    return new Promise(resolve => {
        const timer = setTimeout(() => resolve(FALLBACK), 5000)
        const done = (size: CardSize) => { clearTimeout(timer); resolve(size) }
        const img = new Image()
        img.onload = () => done(fitImageCard(img.naturalWidth, img.naturalHeight))
        img.onerror = () => done(FALLBACK)
        img.src = src
    })
}

/** 一次放多張：每行 cols 張，行高跟著那一行最高的圖。回傳各張相對左上角的位置與整塊大小 */
export function layoutImageGrid(sizes: CardSize[], cols = 4, gap = 20): { positions: { x: number; y: number }[]; w: number; h: number } {
    const positions: { x: number; y: number }[] = []
    let y = 0
    for (let i = 0; i < sizes.length; i += cols) {
        const row = sizes.slice(i, i + cols)
        row.forEach((_, c) => positions.push({ x: c * (IMAGE_CARD_WIDTH + gap), y }))
        y += Math.max(...row.map(s => s.h)) + gap
    }
    const n = Math.min(sizes.length, cols)
    return { positions, w: n * IMAGE_CARD_WIDTH + Math.max(0, n - 1) * gap, h: Math.max(0, y - gap) }
}
