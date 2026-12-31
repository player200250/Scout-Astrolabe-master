// src/utils/boardImage.ts
//
// 把一塊白板畫成圖（MCP view_board 用：畫筆的字只有看圖才讀得到）。
//
// 不碰畫面上那個 editor：拿 snapshot 在記憶體裡另開一個唯讀副本來畫，
// 所以沒打開的白板也能看，也不會改到選取、鏡頭或觸發自動存檔。
// 卡片只畫成「框＋標題」：卡片全文用 read_board 讀更準，畫圖是為了看畫筆、箭頭和位置。

import { createElement } from 'react'
import { Box, Editor, createTLStore, defaultBindingUtils, defaultShapeUtils, defaultTools, loadSnapshot, Rectangle2d, ShapeUtil } from 'tldraw'
import type { TLEditorSnapshot } from 'tldraw'
import type { TLCardShape } from '../components/card-shape/type/CardShape'
import { cardBackground } from '../components/card-shape/type/CardShape'
import { sanitizeSnapshot } from './snapshot'
import { stagedTitle, stagedVisibility } from './staging'

/** 圖片長邊上限（px）：再大 Claude 那邊也會被縮小 */
export const BOARD_IMAGE_MAX = 1568
const PADDING = 24

export interface Region { x: number; y: number; w: number; h: number }
export interface BoardImage { blob: Blob; width: number; height: number; region: Region; scale: number; strokes: number }

class CardOutlineUtil extends ShapeUtil<TLCardShape> {
    static override type = 'card' as const
    override getDefaultProps() { return { w: 280, h: 200 } as TLCardShape['props'] }
    override getGeometry(s: TLCardShape) { return new Rectangle2d({ width: s.props.w, height: s.props.h, isFilled: true }) }
    override component() { return null }
    override indicator() { return null }
    override toSvg(s: TLCardShape) {
        const { w, h } = s.props
        const bg = cardBackground(s.props.color, false)
        const size = 18
        const perLine = Math.max(4, Math.floor((w - 24) / size))
        const chars = [...stagedTitle(s.props as unknown as Record<string, unknown>)]
        const lines = Math.max(1, Math.min(4, Math.floor((h - 16) / (size * 1.4))))
        return createElement('g', null,
            // 沒選顏色的卡是 var(--…)，圖裡吃不到 CSS 變數會變全黑
            createElement('rect', { width: w, height: h, rx: 8, fill: bg.startsWith('#') ? bg : '#ffffff', stroke: '#94a3b8' }),
            ...Array.from({ length: lines }, (_, i) =>
                createElement('text', { key: i, x: 12, y: 12 + size + i * size * 1.4, fontSize: size, fontFamily: 'sans-serif', fill: '#334155' },
                    chars.slice(i * perLine, (i + 1) * perLine).join(''))),
        )
    }
}

const shapeUtils = [...defaultShapeUtils, CardOutlineUtil]

export function blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
        reader.onerror = () => reject(reader.error ?? new Error('讀取圖片失敗'))
        reader.readAsDataURL(blob)
    })
}

/** region 不給＝整塊白板。沒有東西可畫回 null */
export async function renderBoardImage(snapshot: TLEditorSnapshot, region?: Region): Promise<BoardImage | null> {
    const store = createTLStore({ shapeUtils, bindingUtils: defaultBindingUtils })
    loadSnapshot(store, sanitizeSnapshot(snapshot))
    // 白色筆跡在淺色底上看不見：副本裡改成灰色（原資料不動）
    for (const r of store.allRecords()) {
        if (r.typeName === 'shape' && r.type !== 'card' && (r.props as { color?: string }).color === 'white') {
            store.put([{ ...r, props: { ...r.props, color: 'grey' } } as typeof r])
        }
    }
    // 要掛在頁面上：tldraw 量文字（畫框標題、文字圖形）得有版面才量得到
    const container = document.createElement('div')
    container.style.cssText = 'position:fixed;left:-99999px;top:0;width:1000px;height:1000px;pointer-events:none'
    document.body.appendChild(container)
    let editor: Editor | null = null
    try {
        const ed = editor = new Editor({
            store, shapeUtils, bindingUtils: defaultBindingUtils, tools: defaultTools,
            getContainer: () => container, getShapeVisibility: stagedVisibility, autoFocus: false,
        })
        const items = ed.getCurrentPageShapes().flatMap(shape => {
            const bounds = ed.isShapeHidden(shape) ? undefined : ed.getShapePageBounds(shape)
            return bounds ? [{ shape, bounds }] : []
        })
        if (!items.length) return null
        const area = region ? new Box(region.x, region.y, region.w, region.h) : Box.Common(items.map(i => i.bounds))
        const shapes = items.filter(i => area.includes(i.bounds)).map(i => i.shape)
        if (!shapes.length) return null
        const padding = region ? 0 : PADDING
        const scale = Math.min(2, BOARD_IMAGE_MAX / (Math.max(area.w, area.h) + padding * 2))
        const { blob, width, height } = await ed.toImage(shapes, { format: 'png', background: true, darkMode: false, bounds: area.clone(), padding, scale, pixelRatio: 1 })
        // 回報圖片實際涵蓋的範圍（含留白），Claude 才能從圖上的位置換算出要放大的座標
        const r = Math.round
        return {
            blob, width: r(width), height: r(height), scale,
            region: { x: r(area.x - padding), y: r(area.y - padding), w: r(area.w + padding * 2), h: r(area.h + padding * 2) },
            strokes: shapes.filter(s => s.type === 'draw').length,
        }
    } finally {
        editor?.dispose()
        container.remove()
    }
}
