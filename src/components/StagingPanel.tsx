// src/components/StagingPanel.tsx
//
// 白板左側的「暫存區」：收件匣（或別塊白板）送過來、還沒排上畫布的卡片。
// 資料就是本板 snapshot 裡 meta.staged 的 shape（見 utils/staging.ts）；畫布上被 getShapeVisibility 藏起來。
//
// 放上白板兩條路：拖到畫布（放手處）、按「放上白板」（目前視野中央附近的空位）。
// 兩者都是一次 updateShape 把 meta.staged 設成 false（見 UNSTAGE_META），前面先 markHistoryStoppingPoint，Ctrl+Z 一步就回到暫存區。
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { useEditor, useValue } from 'tldraw'
import type { Editor, TLShape, TLShapeId } from 'tldraw'
import { T } from '../theme/tokens'
import { Z_TOOL_SUBMENU } from '../constants'
import { placeStagedShape } from '../utils/stagingEditor'
import { isStaged, stagedTitle, relativeTime, findFreeSpot, CARD_TYPE_LABEL } from '../utils/staging'
import type { Rect } from '../utils/staging'

export const STAGING_WIDTH = 272
export const STAGING_COLLAPSED_WIDTH = 44
export const STAGING_COLLAPSED_KEY = 'staging-collapsed'
const DRAG_MIME = 'application/x-scout-staged'

function sizeOf(shape: TLShape): { w: number; h: number } {
    const p = shape.props as { w?: number; h?: number }
    return { w: p.w ?? 240, h: p.h ?? 180 }
}

/** 下方工具列（含與底邊的距離）佔掉的高度：放卡時避開，免得落在工具列底下 */
const TOOLBAR_RESERVED_H = 80
const EDGE_MARGIN = 16

/** 目前真的看得到的畫布範圍（扣掉左側暫存區、下方工具列，四周留邊），換成頁面座標 */
function visiblePageRect(editor: Editor, panelWidth: number): Rect {
    const r = editor.getContainer().getBoundingClientRect()
    const tl = editor.screenToPage({ x: r.left + panelWidth + EDGE_MARGIN, y: r.top + EDGE_MARGIN })
    const br = editor.screenToPage({ x: r.right - EDGE_MARGIN, y: r.bottom - TOOLBAR_RESERVED_H })
    return { x: tl.x, y: tl.y, w: Math.max(0, br.x - tl.x), h: Math.max(0, br.y - tl.y) }
}

function occupiedRects(editor: Editor): Rect[] {
    const rects: Rect[] = []
    for (const s of editor.getCurrentPageShapes()) {
        if (isStaged(s) || editor.isShapeHidden(s)) continue
        const b = editor.getShapePageBounds(s.id)
        if (b) rects.push({ x: b.x, y: b.y, w: b.w, h: b.h })
    }
    return rects
}

export function StagingPanel({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
    const editor = useEditor()
    const panelRef = useRef<HTMLDivElement>(null)
    const [now, setNow] = useState(() => Date.now())

    // 相對時間每分鐘刷新一次
    useEffect(() => {
        const t = setInterval(() => setNow(Date.now()), 60_000)
        return () => clearInterval(t)
    }, [])

    const staged = useValue('staged-shapes', () =>
        editor.getCurrentPageShapes()
            .filter(isStaged)
            .sort((a, b) => Number(b.meta.stagedAt ?? 0) - Number(a.meta.stagedAt ?? 0)),
    [editor])

    const panelWidth = collapsed ? STAGING_COLLAPSED_WIDTH : STAGING_WIDTH

    const placeAtCenter = (id: TLShapeId) => {
        const shape = editor.getShape(id)
        if (!shape) return
        const { w, h } = sizeOf(shape)
        const view = visiblePageRect(editor, panelWidth)
        const spot = findFreeSpot(occupiedRects(editor), w, h, view.x + view.w / 2, view.y + view.h / 2, { within: view })
        placeStagedShape(editor, id, spot)
    }

    // 拖到畫布：走 document capture，搶在 tldraw 的 drop 處理（它會把不認識的拖放內容當外部內容吞掉）之前。
    // 只認自己的 MIME，其餘拖放（圖片、.md 檔）原封不動。
    useEffect(() => {
        const isOurs = (e: DragEvent) => !!e.dataTransfer?.types.includes(DRAG_MIME)
        const onDragOver = (e: DragEvent) => {
            if (!isOurs(e)) return
            e.preventDefault()
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
        }
        const onDrop = (e: DragEvent) => {
            if (!isOurs(e)) return
            e.preventDefault()
            e.stopPropagation()
            if (panelRef.current?.contains(e.target as Node)) return // 放回面板＝取消
            const id = e.dataTransfer?.getData(DRAG_MIME) as TLShapeId
            const shape = id && editor.getShape(id)
            if (!shape) return
            const { w, h } = sizeOf(shape)
            const p = editor.screenToPage({ x: e.clientX, y: e.clientY })
            placeStagedShape(editor, id, { x: p.x - w / 2, y: p.y - h / 2 })
        }
        document.addEventListener('dragover', onDragOver, true)
        document.addEventListener('drop', onDrop, true)
        return () => {
            document.removeEventListener('dragover', onDragOver, true)
            document.removeEventListener('drop', onDrop, true)
        }
    }, [editor])

    const count = staged.length
    const badge = (
        <span style={{
            background: count > 0 ? T.accent : T.bgHover, color: count > 0 ? '#fff' : T.textSecondary,
            borderRadius: 10, padding: '0 7px', fontSize: 12, lineHeight: '20px', minWidth: 8, textAlign: 'center',
        }}>{count}</span>
    )
    const iconBtn: CSSProperties = {
        width: 28, height: 28, borderRadius: 6, border: `1px solid ${T.borderMid}`, background: 'transparent',
        color: T.textSecondary, cursor: 'pointer', fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0,
    }

    return (
        <div
            ref={panelRef}
            aria-label={collapsed ? '暫存區（收合）' : '暫存區'}
            onPointerDown={e => e.stopPropagation()}
            onWheel={e => e.stopPropagation()}
            style={{
                position: 'absolute', left: 0, top: 0, bottom: 0, width: panelWidth, boxSizing: 'border-box',
                background: T.bgPanel, borderRight: `1px solid ${T.borderLight}`,
                display: 'flex', flexDirection: 'column', pointerEvents: 'auto', zIndex: Z_TOOL_SUBMENU - 1,
                transition: 'width 0.15s ease',
            }}
        >
            {collapsed ? (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, paddingTop: 12 }}>
                    <button onClick={onToggle} aria-label="展開暫存區" title="展開暫存區" style={iconBtn}>›</button>
                    <span style={{ writingMode: 'vertical-rl', fontSize: 12, color: T.textSecondary, letterSpacing: 2 }}>暫存區</span>
                    {badge}
                </div>
            ) : (
                <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 14px 8px' }}>
                        <span style={{ fontWeight: 700, color: T.textPrimary, fontSize: 14 }}>暫存區</span>
                        {badge}
                        <span style={{ flex: 1 }} />
                        <button onClick={onToggle} aria-label="收合暫存區" title="收合暫存區" style={iconBtn}>‹</button>
                    </div>
                    <p style={{ margin: '0 14px 10px', fontSize: 12, lineHeight: 1.6, color: T.textSecondary }}>
                        送到這塊白板的卡片會先放這裡。拖到白板上，或按「放上白板」。
                    </p>
                    <div style={{ flex: 1, overflowY: 'auto', padding: '0 12px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {staged.map(s => {
                            const props = s.props as Record<string, unknown>
                            const kind = CARD_TYPE_LABEL[String(props.type)] ?? '卡片'
                            const from = String(s.meta.stagedFrom ?? '')
                            const at = Number(s.meta.stagedAt ?? 0)
                            return (
                                <div
                                    key={s.id}
                                    draggable
                                    onDragStart={e => {
                                        e.dataTransfer.setData(DRAG_MIME, s.id)
                                        e.dataTransfer.effectAllowed = 'move'
                                    }}
                                    style={{
                                        background: T.bgCard, border: `1px solid ${T.borderMid}`, borderRadius: 10,
                                        padding: '10px 12px', cursor: 'grab',
                                    }}
                                >
                                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, color: T.textSecondary, marginBottom: 4, minWidth: 0 }}>
                                        <span style={{ background: T.bgHover, color: T.textPrimary, borderRadius: 4, padding: '0 5px', flexShrink: 0 }}>{kind}</span>
                                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                            {[from, at ? relativeTime(at, now) : ''].filter(Boolean).join(' · ')}
                                        </span>
                                    </div>
                                    <div style={{ fontSize: 13, lineHeight: 1.5, color: T.textPrimary, wordBreak: 'break-word' }}>{stagedTitle(props)}</div>
                                    <button
                                        onClick={() => placeAtCenter(s.id)}
                                        style={{
                                            marginTop: 8, background: 'transparent', border: `1px solid ${T.borderMid}`, color: T.accent,
                                            borderRadius: 6, padding: '3px 8px', fontSize: 12, cursor: 'pointer',
                                        }}
                                    >放上白板</button>
                                </div>
                            )
                        })}
                        {count === 0 && (
                            <div style={{ padding: '32px 8px', textAlign: 'center', color: T.textSecondary, fontSize: 13 }}>都排好了</div>
                        )}
                    </div>
                </>
            )}
        </div>
    )
}
