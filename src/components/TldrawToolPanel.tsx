import { useState, useRef, useEffect, type ReactNode } from "react"
import { useEditor, DefaultColorStyle, DefaultSizeStyle } from "tldraw"
import { Z_TOOL_SUBMENU, Z_MODAL } from "../constants"
import type { TLDefaultColorStyle, TLDefaultSizeStyle, TLShapeId } from "tldraw"
import { useSnapMode } from "../hooks/useSnapMode"
import { resolveTidyTargets, TIDY_GAP } from "../utils/snapPref"
import { showToast } from "../utils/toast"
import { planToolbar } from "../utils/toolbarLayout"
import { GeoShapeGeoStyle } from "@tldraw/tlschema"
import type { TLGeoShapeGeoStyle } from "@tldraw/tlschema"
import type { CardType } from "./card-shape/type/CardShape"
import { alignShapes } from "../utils/align"
import { canAttachFile } from "../platform/fileStore"
import { T } from '../theme/tokens'
import { Icon } from './ui/icons'
import type { IconName } from './ui/icons'

/* ─── Style constants ─── */
const DRAW_COLORS: { id: TLDefaultColorStyle; css: string; label: string }[] = [
    { id: 'black',  css: '#1d1d1d', label: '黑' },
    { id: 'white',  css: '#f0f0f0', label: '白' },
    { id: 'red',    css: '#e03131', label: '紅' },
    { id: 'orange', css: '#f76707', label: '橙' },
    { id: 'yellow', css: '#f59f00', label: '黃' },
    { id: 'green',  css: '#2f9e44', label: '綠' },
    { id: 'blue',   css: '#1971c2', label: '藍' },
    { id: 'violet', css: '#7048e8', label: '紫' },
]

const SIZE_OPTIONS: { id: TLDefaultSizeStyle; label: string }[] = [
    { id: 's',  label: 'S' },
    { id: 'm',  label: 'M' },
    { id: 'l',  label: 'L' },
    { id: 'xl', label: 'XL' },
]

/* ─── SVG icon library ─── */
// All icons: 16×16 rendered, 18×18 viewBox, currentColor, strokeWidth 1.5
const IcoSelect = (
    <svg width="16" height="16" viewBox="0 0 18 18">
        <path d="M4 2L4 14L7.5 11L9.5 15.5L11 14.8L9 10.2L13.5 10.2Z" fill="currentColor"/>
    </svg>
)
const IcoHand = (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7 10V6a1.2 1.2 0 012.4 0v4"/>
        <path d="M9.4 9V5.5a1.2 1.2 0 012.4 0V10"/>
        <path d="M11.8 9V7a1.2 1.2 0 012.4 0v3.5c0 3-1.6 5.5-5 5.5s-5-2.5-5-5.5V10a1.2 1.2 0 012.4 0"/>
    </svg>
)
const IcoDraw = (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3.5 14.5l1.5-4L13 3l2 2-8 8.5-3.5 1z"/>
        <path d="M13 3l2 2"/>
    </svg>
)
const IcoHighlight = (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 15.5h10"/>
        <path d="M4.5 10.5L9 5l4 4-4.5 5.5H5.5z"/>
        <path d="M9 5l4 4"/>
    </svg>
)
const IcoEraser = (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 15.5h12"/>
        <path d="M6.5 15.5L3.5 12 9 6.5l5 5-3.5 4H6.5z"/>
        <path d="M3.5 12l3 3.5"/>
    </svg>
)
const IcoLine = (
    <svg width="16" height="16" viewBox="0 0 18 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <line x1="3.5" y1="14.5" x2="14.5" y2="3.5"/>
    </svg>
)
const IcoRect = (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5">
        <rect x="3" y="4.5" width="12" height="9" rx="1.5"/>
    </svg>
)
const IcoCircle = (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5">
        <circle cx="9" cy="9" r="6"/>
    </svg>
)
const IcoTriangle = (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
        <path d="M9 2.5L16.5 15.5H1.5Z"/>
    </svg>
)
const IcoArrow = (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 14L14 4M14 4H9M14 4v5"/>
    </svg>
)
const IcoTextCard = (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
        <path d="M3 5h12M3 8.5h9M3 12h10M3 15.5h6"/>
    </svg>
)
const IcoImageCard = (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="3" width="14" height="12" rx="1.5"/>
        <circle cx="6" cy="7" r="1.4" fill="currentColor" stroke="none"/>
        <path d="M2 12l4-3.5 3 3 2-2 5 4.5"/>
    </svg>
)
const IcoTodoCard = (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 5.5l1.5 1.5L7 4"/>
        <path d="M9.5 5.5h5"/>
        <path d="M3 9.5l1.5 1.5L7 8"/>
        <path d="M9.5 9.5h4"/>
        <path d="M3 13.5l1.5 1.5L7 12"/>
        <path d="M9.5 13.5h3.5"/>
    </svg>
)
const IcoLinkCard = (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 8a3.5 3.5 0 015 5l-1.5 1.5a3.5 3.5 0 01-5-5"/>
        <path d="M8 10a3.5 3.5 0 01-5-5L4.5 3.5a3.5 3.5 0 015 5"/>
        <line x1="7" y1="11" x2="11" y2="7"/>
    </svg>
)
const IcoBoardCard = (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
        <rect x="2" y="2" width="14" height="14" rx="2"/>
        <path d="M2 7.5h14M7.5 7.5v8.5"/>
    </svg>
)
const IcoColumnCard = (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
        <rect x="2" y="3" width="5.5" height="12" rx="1.5"/>
        <rect x="10.5" y="3" width="5.5" height="12" rx="1.5"/>
    </svg>
)
const IcoHeadingCard = (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 4v10M3 9h8M11 4v10"/>
        <path d="M13.5 13l2-8" strokeWidth="1.4"/>
    </svg>
)
const IcoStickyCard = (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 3h8.5L15 6.5V15H3V3z"/>
        <path d="M11.5 3v3.5H15"/>
    </svg>
)
const IcoTableCard = (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="3" width="14" height="12" rx="1.5"/>
        <path d="M2 7.5h14"/>
        <path d="M7 7.5v7.5"/>
        <path d="M12 7.5v7.5"/>
    </svg>
)
const IcoColorCard = (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="3" width="14" height="12" rx="1.5"/>
        <path d="M2 8.5h14"/>
        <circle cx="5.5" cy="12" r="1.5" fill="currentColor" stroke="none"/>
        <circle cx="9" cy="12" r="1.5" fill="currentColor" stroke="none"/>
        <circle cx="12.5" cy="12" r="1.5" fill="currentColor" stroke="none"/>
    </svg>
)
const IcoFileCard = (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 2h7l4 4v11H4V2z"/>
        <path d="M11 2v4h4"/>
        <path d="M7 10h5M7 13h3"/>
    </svg>
)
const IcoAlign = (
    <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
        <path d="M3 5h12M5 9h8M4 13h10"/>
    </svg>
)

/* drag ghost chars (text-only, shown during HTML drag) */
const DRAG_GHOST: Record<string, string> = {
    text: 'T', todo: '✓', link: '⌘', image: '⬜', board: '⊞', column: '▥', heading: 'H', sticky: '📌', table: '▦', color: '🎨',
}

/* ─── Types ─── */
export interface CardCreators {
    createTextCard: () => void
    createImageCard: (imgBase64: string) => void
    createTodoCard: () => void
    createLinkCard: () => void
    createBoardCard: () => void
    createColumnCard: () => void
    createHeadingCard: () => void
    createStickyCard: () => void
    createTableCard: (cols: number) => void
    createColorCard: () => void
    createFileCard?: () => void
    openImageInput: () => void
}

/* ─── Shared tooltip ─── */
function Tooltip({ label }: { label: string }) {
    return (
        <div style={{
            // 工具列在畫面下方，提示一律往上冒
            position: 'absolute', bottom: 44, left: '50%', transform: 'translateX(-50%)',
            background: '#1a1a1a', color: 'white', fontSize: 12,
            padding: '4px 8px', borderRadius: 6, whiteSpace: 'nowrap',
            pointerEvents: 'none', zIndex: Z_MODAL,
            boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
        }}>
            {label}
            <div style={{
                position: 'absolute', bottom: -4, left: '50%', transform: 'translateX(-50%)',
                width: 0, height: 0,
                borderLeft: '4px solid transparent', borderRight: '4px solid transparent',
                borderTop: '4px solid #1a1a1a',
            }} />
        </div>
    )
}

/* ================================================
   表格卡片按鈕（點擊彈出欄數選單）
================================================ */
function TableCardButton({
    createTableCard, btnHover, onDragStart: onDragStartCb, onDragEnd: onDragEndCb,
}: {
    createTableCard: (cols: number) => void
    btnHover?: string
    onDragStart?: () => void
    onDragEnd?: () => void
}) {
    const [open, setOpen] = useState(false)
    const [hovered, setHovered] = useState(false)
    const [dragging, setDragging] = useState(false)
    const hBg = btnHover ?? '#f0f0f0'
    const panelBg = T.bgPanel
    const panelBorder = T.borderLight

    return (
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <button
                draggable
                onClick={() => setOpen(o => !o)}
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                onDragStart={(e) => {
                    setDragging(true)
                    onDragStartCb?.()
                    e.dataTransfer.setData('cardType', 'table')
                    e.dataTransfer.effectAllowed = 'copy'
                    const ghost = document.createElement('div')
                    ghost.textContent = DRAG_GHOST['table']
                    ghost.style.cssText = 'position:fixed;top:-100px;font-size:22px;background:white;border-radius:8px;padding:6px 10px;box-shadow:0 4px 12px rgba(0,0,0,0.15)'
                    document.body.appendChild(ghost)
                    e.dataTransfer.setDragImage(ghost, 20, 20)
                    setTimeout(() => document.body.removeChild(ghost), 0)
                }}
                onDragEnd={() => { setDragging(false); onDragEndCb?.() }}
                style={{
                    width: 36, height: 36, borderRadius: 8, border: 'none',
                    background: open || dragging ? (T.accentBg) : hovered ? hBg : 'transparent',
                    cursor: 'grab',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: open ? (T.accent) : (T.textSecondary),
                    transition: 'background 0.12s, color 0.12s',
                    padding: 0, opacity: dragging ? 0.5 : 1,
                }}
            >
                {IcoTableCard}
            </button>
            {hovered && !open && !dragging && <Tooltip label="表格卡片" />}
            {open && (
                <div style={{
                    position: 'absolute', bottom: 44, left: '50%', transform: 'translateX(-50%)',
                    background: panelBg, borderRadius: 10,
                    boxShadow: T.shadowLg,
                    border: `1px solid ${panelBorder}`,
                    padding: '4px 0', zIndex: Z_MODAL, minWidth: 90,
                }}>
                    <div style={{ fontSize: 11, color: T.textMuted, padding: '6px 12px 4px', fontWeight: 600, letterSpacing: '0.04em' }}>欄數</div>
                    {[2, 3, 4].map(cols => (
                        <button
                            key={cols}
                            onClick={() => { createTableCard(cols); setOpen(false) }}
                            style={{
                                display: 'block', width: '100%',
                                padding: '7px 14px', border: 'none',
                                background: 'transparent', cursor: 'pointer',
                                fontSize: 13, textAlign: 'left',
                                color: T.textPrimary,
                            }}
                            onMouseEnter={e => (e.currentTarget.style.background = T.bgHover)}
                            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                        >{cols} 欄{cols === 3 ? '（預設）' : ''}</button>
                    ))}
                </div>
            )}
        </div>
    )
}

/* ================================================
   可拖曳的卡片建立按鈕
================================================ */
function DraggableCardButton({
    icon, label, cardType, onClick,
    onDragStart: onDragStartCb, onDragEnd: onDragEndCb,
    btnHover,
}: {
    icon: ReactNode
    label: string
    cardType: CardType | 'column'
    onClick: () => void
    onDragStart?: () => void
    onDragEnd?: () => void
    btnHover?: string
}) {
    const [hovered, setHovered] = useState(false)
    const [dragging, setDragging] = useState(false)
    const hBg = btnHover ?? '#f0f0f0'

    return (
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <button
                draggable
                onClick={onClick}
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                onDragStart={(e) => {
                    setDragging(true)
                    onDragStartCb?.()
                    e.dataTransfer.setData('cardType', cardType)
                    e.dataTransfer.effectAllowed = 'copy'
                    const ghost = document.createElement('div')
                    ghost.textContent = DRAG_GHOST[cardType] ?? cardType[0].toUpperCase()
                    ghost.style.cssText = 'position:fixed;top:-100px;font-size:22px;background:white;border-radius:8px;padding:6px 10px;box-shadow:0 4px 12px rgba(0,0,0,0.15)'
                    document.body.appendChild(ghost)
                    e.dataTransfer.setDragImage(ghost, 20, 20)
                    setTimeout(() => document.body.removeChild(ghost), 0)
                }}
                onDragEnd={() => { setDragging(false); onDragEndCb?.() }}
                style={{
                    width: 36, height: 36, borderRadius: 8, border: 'none',
                    background: dragging
                        ? (T.accentBg)
                        : hovered ? hBg : 'transparent',
                    cursor: 'grab',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: T.textSecondary,
                    transition: 'background 0.12s, color 0.12s',
                    padding: 0, opacity: dragging ? 0.5 : 1,
                }}
            >
                {icon}
            </button>
            {hovered && !dragging && <Tooltip label={label} />}
        </div>
    )
}

/* ================================================
   一般工具按鈕
================================================ */
function SidebarButton({
    icon, label, onClick, isActive, 
    btnHover, btnActive, btnColor, btnActiveColor,
}: {
    icon: ReactNode
    label: string
    onClick: () => void
    isActive?: boolean
    btnHover?: string
    btnActive?: string
    btnColor?: string
    btnActiveColor?: string
}) {
    const [hovered, setHovered] = useState(false)
    const hBg   = btnHover      ?? '#f0f0f0'
    const aBg   = btnActive     ?? '#e8f0fe'
    const color = btnColor      ?? '#888'
    const aColor = btnActiveColor ?? '#2563eb'

    return (
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <button
                onClick={onClick}
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                style={{
                    width: 36, height: 36, borderRadius: 8, border: 'none',
                    background: isActive ? aBg : hovered ? hBg : 'transparent',
                    cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: isActive ? aColor : hovered ? (T.textPrimary) : color,
                    transition: 'background 0.12s, color 0.12s',
                    padding: 0,
                }}
            >
                {icon}
            </button>
            {hovered && <Tooltip label={label} />}
        </div>
    )
}

/* ================================================
   對齊子選單
================================================ */
function AlignSubmenu({ onAlign, onTidy, alignMenuBg, alignMenuBorder, btnHover }: {
    onAlign: (dir: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') => void
    onTidy: () => void
    alignMenuBg?: string
    alignMenuBorder?: string
    btnHover?: string
}) {
    const [hovered, setHovered] = useState(false)
    const [open, setOpen] = useState(false)
    const hBg = btnHover ?? '#f0f0f0'
    const menuBg = alignMenuBg ?? 'white'
    const menuBorder = alignMenuBorder ?? '#eee'

    // 與右鍵選單的「對齊」子選單是同六個操作，所以用同一組圖示 —— 兩個入口
    // 長得不一樣的話，使用者得分別學兩次。（原本是 ⇤↔⇥⇡↕⇣ 單色箭頭。）
    const alignButtons: { dir: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'; icon: IconName; label: string }[] = [
        { dir: 'left',   icon: 'alignLeft',    label: '靠左對齊' },
        { dir: 'center', icon: 'alignCenterX', label: '水平置中' },
        { dir: 'right',  icon: 'alignRight',   label: '靠右對齊' },
        { dir: 'top',    icon: 'alignTop',     label: '靠上對齊' },
        { dir: 'middle', icon: 'alignCenterY', label: '垂直置中' },
        { dir: 'bottom', icon: 'alignBottom',  label: '靠下對齊' },
    ]

    return (
        <div style={{ position: 'relative' }}>
            <button
                onClick={() => setOpen(o => !o)}
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                style={{
                    width: 36, height: 36, borderRadius: 8, border: 'none',
                    background: open
                        ? (T.accentBg)
                        : hovered ? hBg : 'transparent',
                    cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: open
                        ? (T.accent)
                        : hovered ? (T.textPrimary) : (T.textPrimary),
                    transition: 'background 0.12s, color 0.12s', padding: 0,
                }}
            >
                {IcoAlign}
            </button>

            {hovered && !open && <Tooltip label="對齊工具" />}

            {open && (
                <div style={{
                    position: 'absolute', bottom: 44, left: '50%', transform: 'translateX(-50%)',
                    background: menuBg, borderRadius: 10,
                    boxShadow: T.shadowMd,
                    border: `1px solid ${menuBorder}`, padding: 6,
                    display: 'grid', gridTemplateColumns: '1fr 1fr 1fr',
                    gap: 4, zIndex: Z_MODAL,
                }}>
                    {alignButtons.map(btn => (
                        <button
                            key={btn.dir}
                            onClick={() => { onAlign(btn.dir); setOpen(false) }}
                            title={btn.label}
                            style={{
                                width: 32, height: 32, borderRadius: 6, border: 'none',
                                background: 'transparent', cursor: 'pointer', fontSize: 16,
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                color: T.textPrimary,
                            }}
                            onMouseEnter={e => (e.currentTarget.style.background = hBg)}
                            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                        ><Icon name={btn.icon} size="md" /></button>
                    ))}

                    {/* 重新整理：跨滿三欄，因為它不是「第七個對齊方向」而是另一種操作
                        （對齊只動一個軸，這個會重新擺放全部選取的卡）。 */}
                    <button
                        onClick={() => { onTidy(); setOpen(false) }}
                        title="重新整理（把選取的卡片排成格狀）"
                        style={{
                            gridColumn: '1 / -1', marginTop: 4, height: 30, borderRadius: 6,
                            border: `1px solid ${menuBorder}`, background: 'transparent', cursor: 'pointer',
                            // ⚠️ inline-flex 不能省：<Icon> 的 svg 是 display:block，
                            // 放進預設 inline-block 的按鈕會自己占一行、圖示疊到文字上。
                            display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5,
                            color: T.textPrimary, fontSize: 12, whiteSpace: 'nowrap',
                        }}
                        onMouseEnter={e => (e.currentTarget.style.background = hBg)}
                        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                    ><Icon name="tidy" size="sm" />重新整理</button>
                </div>
            )}
        </div>
    )
}

/* ================================================
   筆刷按鈕（含顏色 + 大小面板）
================================================ */
function DrawButton({
    isOpen, onToggle, drawColor, drawSize, onColorChange, onSizeChange,
    isActive, btnHover, btnActive, btnColor, btnActiveColor,
}: {
    isOpen: boolean
    onToggle: () => void
    drawColor: TLDefaultColorStyle
    drawSize: TLDefaultSizeStyle
    onColorChange: (c: TLDefaultColorStyle) => void
    onSizeChange: (s: TLDefaultSizeStyle) => void
    isActive: boolean
    btnHover?: string
    btnActive?: string
    btnColor?: string
    btnActiveColor?: string
}) {
    const [hovered, setHovered] = useState(false)
    const hBg  = btnHover      ?? '#f0f0f0'
    const aBg  = btnActive     ?? '#e8f0fe'
    const col  = btnColor      ?? '#888'
    const aCol = btnActiveColor ?? '#2563eb'
    const panelBg     = T.bgPanel
    const panelBorder = T.borderLight
    const dotCss = DRAW_COLORS.find(c => c.id === drawColor)?.css ?? '#1d1d1d'
    const showActive = isActive || isOpen

    return (
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <button
                onClick={onToggle}
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                style={{
                    width: 36, height: 36, borderRadius: 8, border: 'none',
                    background: showActive ? aBg : hovered ? hBg : 'transparent',
                    cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: showActive ? aCol : hovered ? (T.textPrimary) : col,
                    transition: 'background 0.12s, color 0.12s',
                    padding: 0, position: 'relative',
                }}
            >
                {IcoDraw}
                {/* 目前顏色小圓點 */}
                <div style={{
                    position: 'absolute', bottom: 4, right: 4,
                    width: 6, height: 6, borderRadius: '50%',
                    background: dotCss,
                    border: `1.5px solid ${T.bgPanel}`,
                    pointerEvents: 'none',
                }} />
            </button>

            {hovered && !isOpen && <Tooltip label="筆刷工具" />}

            {isOpen && (
                <div style={{
                    position: 'absolute', bottom: 44, left: '50%', transform: 'translateX(-50%)',
                    background: panelBg, borderRadius: 12,
                    boxShadow: T.shadowLg,
                    border: `1px solid ${panelBorder}`,
                    padding: '10px 12px', zIndex: Z_MODAL, minWidth: 184,
                }}>
                    <div style={{ fontSize: 11, color: T.textMuted, marginBottom: 8, fontWeight: 600, letterSpacing: '0.04em' }}>顏色</div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginBottom: 12 }}>
                        {DRAW_COLORS.map(c => (
                            <button
                                key={c.id}
                                title={c.label}
                                onClick={() => onColorChange(c.id)}
                                style={{
                                    width: 28, height: 28, borderRadius: 6,
                                    background: c.css, cursor: 'pointer', padding: 0,
                                    border: drawColor === c.id
                                        ? `2.5px solid ${T.accent}`
                                        : '2px solid transparent',
                                    outline: 'none', transition: 'transform 0.1s',
                                    boxShadow: c.id === 'white' ? `inset 0 0 0 1px ${T.borderMid}` : 'none',
                                }}
                                onMouseEnter={e => { e.currentTarget.style.transform = 'scale(1.15)' }}
                                onMouseLeave={e => { e.currentTarget.style.transform = 'scale(1)' }}
                            />
                        ))}
                    </div>
                    <div style={{ fontSize: 11, color: T.textMuted, marginBottom: 8, fontWeight: 600, letterSpacing: '0.04em' }}>大小</div>
                    <div style={{ display: 'flex', gap: 5 }}>
                        {SIZE_OPTIONS.map(s => (
                            <button
                                key={s.id}
                                onClick={() => onSizeChange(s.id)}
                                style={{
                                    flex: 1, height: 28, borderRadius: 6, border: 'none', cursor: 'pointer',
                                    background: drawSize === s.id
                                        ? (T.accentBgStrong)
                                        : (T.bgHover),
                                    fontSize: 11, fontWeight: 700,
                                    color: drawSize === s.id
                                        ? (T.accent)
                                        : (T.textSecondary),
                                    transition: 'background 0.1s, color 0.1s',
                                }}
                            >{s.label}</button>
                        ))}
                    </div>
                </div>
            )}
        </div>
    )
}

/* ================================================
   橡皮擦按鈕（含大小面板）
================================================ */
function EraserButton({
    isOpen, onToggle, eraserSize, onSizeChange,
    isActive, btnHover, btnActive, btnColor, btnActiveColor,
}: {
    isOpen: boolean
    onToggle: () => void
    eraserSize: TLDefaultSizeStyle
    onSizeChange: (s: TLDefaultSizeStyle) => void
    isActive: boolean
    btnHover?: string
    btnActive?: string
    btnColor?: string
    btnActiveColor?: string
}) {
    const [hovered, setHovered] = useState(false)
    const hBg  = btnHover      ?? '#f0f0f0'
    const aBg  = btnActive     ?? '#e8f0fe'
    const col  = btnColor      ?? '#888'
    const aCol = btnActiveColor ?? '#2563eb'
    const panelBg     = T.bgPanel
    const panelBorder = T.borderLight
    const showActive = isActive || isOpen

    return (
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <button
                onClick={onToggle}
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                style={{
                    width: 36, height: 36, borderRadius: 8, border: 'none',
                    background: showActive ? aBg : hovered ? hBg : 'transparent',
                    cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: showActive ? aCol : hovered ? (T.textPrimary) : col,
                    transition: 'background 0.12s, color 0.12s', padding: 0,
                }}
            >
                {IcoEraser}
                {isOpen && (
                    <div style={{
                        position: 'absolute', bottom: 4, right: 4,
                        width: 5, height: 5, borderRadius: '50%',
                        background: aCol,
                        border: `1.5px solid ${T.bgPanel}`,
                        pointerEvents: 'none',
                    }} />
                )}
            </button>

            {hovered && !isOpen && <Tooltip label="橡皮擦" />}

            {isOpen && (
                <div style={{
                    position: 'absolute', bottom: 44, left: '50%', transform: 'translateX(-50%)',
                    background: panelBg, borderRadius: 12,
                    boxShadow: T.shadowLg,
                    border: `1px solid ${panelBorder}`,
                    padding: '10px 12px', zIndex: Z_MODAL, minWidth: 152,
                }}>
                    <div style={{ fontSize: 11, color: T.textMuted, marginBottom: 8, fontWeight: 600, letterSpacing: '0.04em' }}>大小</div>
                    <div style={{ display: 'flex', gap: 5 }}>
                        {SIZE_OPTIONS.map(s => (
                            <button
                                key={s.id}
                                onClick={() => onSizeChange(s.id)}
                                style={{
                                    flex: 1, height: 28, borderRadius: 6, border: 'none', cursor: 'pointer',
                                    background: eraserSize === s.id
                                        ? (T.accentBgStrong)
                                        : (T.bgHover),
                                    fontSize: 11, fontWeight: 700,
                                    color: eraserSize === s.id
                                        ? (T.accent)
                                        : (T.textSecondary),
                                    transition: 'background 0.1s, color 0.1s',
                                }}
                            >{s.label}</button>
                        ))}
                    </div>
                </div>
            )}
        </div>
    )
}

/* ================================================
   螢光筆按鈕（含大小面板）
================================================ */
function HighlightButton({
    isOpen, onToggle, highlightSize, onSizeChange,
    isActive, btnHover, btnActive, btnColor, btnActiveColor,
}: {
    isOpen: boolean
    onToggle: () => void
    highlightSize: TLDefaultSizeStyle
    onSizeChange: (s: TLDefaultSizeStyle) => void
    isActive: boolean
    btnHover?: string
    btnActive?: string
    btnColor?: string
    btnActiveColor?: string
}) {
    const [hovered, setHovered] = useState(false)
    const hBg  = btnHover      ?? '#f0f0f0'
    const aBg  = btnActive     ?? '#e8f0fe'
    const col  = btnColor      ?? '#888'
    const aCol = btnActiveColor ?? '#2563eb'
    const panelBg     = T.bgPanel
    const panelBorder = T.borderLight
    const showActive = isActive || isOpen

    return (
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <button
                onClick={onToggle}
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                style={{
                    width: 36, height: 36, borderRadius: 8, border: 'none',
                    background: showActive ? aBg : hovered ? hBg : 'transparent',
                    cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: showActive ? aCol : hovered ? (T.textPrimary) : col,
                    transition: 'background 0.12s, color 0.12s', padding: 0,
                }}
            >
                {IcoHighlight}
                {isOpen && (
                    <div style={{
                        position: 'absolute', bottom: 4, right: 4,
                        width: 5, height: 5, borderRadius: '50%',
                        background: aCol,
                        border: `1.5px solid ${T.bgPanel}`,
                        pointerEvents: 'none',
                    }} />
                )}
            </button>

            {hovered && !isOpen && <Tooltip label="螢光筆" />}

            {isOpen && (
                <div style={{
                    position: 'absolute', bottom: 44, left: '50%', transform: 'translateX(-50%)',
                    background: panelBg, borderRadius: 12,
                    boxShadow: T.shadowLg,
                    border: `1px solid ${panelBorder}`,
                    padding: '10px 12px', zIndex: Z_MODAL, minWidth: 152,
                }}>
                    <div style={{ fontSize: 11, color: T.textMuted, marginBottom: 8, fontWeight: 600, letterSpacing: '0.04em' }}>大小</div>
                    <div style={{ display: 'flex', gap: 5 }}>
                        {SIZE_OPTIONS.map(s => (
                            <button
                                key={s.id}
                                onClick={() => onSizeChange(s.id)}
                                style={{
                                    flex: 1, height: 28, borderRadius: 6, border: 'none', cursor: 'pointer',
                                    background: highlightSize === s.id
                                        ? (T.accentBgStrong)
                                        : (T.bgHover),
                                    fontSize: 11, fontWeight: 700,
                                    color: highlightSize === s.id
                                        ? (T.accent)
                                        : (T.textSecondary),
                                    transition: 'background 0.1s, color 0.1s',
                                }}
                            >{s.label}</button>
                        ))}
                    </div>
                </div>
            )}
        </div>
    )
}

/* ================================================
   主組件
================================================ */
export default function TldrawToolPanel({
    createTextCard, createTodoCard, createLinkCard,
    createBoardCard, createColumnCard, createHeadingCard, createStickyCard, createTableCard, createColorCard, createFileCard, openImageInput,
    leftInset = 0,
}: CardCreators & {
    /** 左側被暫存區佔掉的寬度；工具列在剩下的畫布寬度裡置中 */
    leftInset?: number
}) {
    const editor = useEditor()
    const currentTool = editor.getCurrentToolId()
    const setTool = (tool: string) => editor.setCurrentTool(tool)
    const { snap, toggle: toggleSnap } = useSnapMode(editor)
    const draggingCardType = useRef<string | null>(null)
    const toolbarRef = useRef<HTMLDivElement>(null)
    const laneRef = useRef<HTMLDivElement>(null)

    /* ── 可用寬度：放不下的按鈕收進「⋯ 更多」 ── */
    const [laneWidth, setLaneWidth] = useState(Infinity)
    useEffect(() => {
        const el = laneRef.current
        if (!el) return
        const ro = new ResizeObserver(([entry]) => setLaneWidth(entry.contentRect.width))
        ro.observe(el)
        return () => ro.disconnect()
    }, [])

    /* ── 面板狀態 ── */
    const [openPanel, setOpenPanel]           = useState<'draw' | 'eraser' | 'highlight' | 'more' | null>(null)
    const [drawColor, setDrawColor]           = useState<TLDefaultColorStyle>('black')
    const [drawSize, setDrawSize]             = useState<TLDefaultSizeStyle>('m')
    const [eraserSize, setEraserSize]         = useState<TLDefaultSizeStyle>('m')
    const [highlightSize, setHighlightSize]   = useState<TLDefaultSizeStyle>('m')
    const [activeGeo, setActiveGeo]           = useState<TLGeoShapeGeoStyle>('rectangle')

    /* ── 工具列外點擊關閉面板 ── */
    useEffect(() => {
        if (!openPanel) return
        const handler = (e: MouseEvent) => {
            if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node))
                setOpenPanel(null)
        }
        document.addEventListener('mousedown', handler)
        return () => document.removeEventListener('mousedown', handler)
    }, [openPanel])

    /* ── 筆刷 handlers ── */
    const handleDrawToggle = () => {
        if (openPanel === 'draw') { setOpenPanel(null); return }
        setTool('draw')
        editor.setStyleForNextShapes(DefaultColorStyle, drawColor)
        editor.setStyleForNextShapes(DefaultSizeStyle, drawSize)
        setOpenPanel('draw')
    }
    const handleColorChange = (color: TLDefaultColorStyle) => {
        setDrawColor(color)
        editor.setStyleForNextShapes(DefaultColorStyle, color)
    }
    const handleDrawSizeChange = (size: TLDefaultSizeStyle) => {
        setDrawSize(size)
        editor.setStyleForNextShapes(DefaultSizeStyle, size)
    }

    /* ── 螢光筆 handlers ── */
    const handleHighlightToggle = () => {
        if (openPanel === 'highlight') { setOpenPanel(null); return }
        setTool('highlight')
        editor.setStyleForNextShapes(DefaultSizeStyle, highlightSize)
        setOpenPanel('highlight')
    }
    const handleHighlightSizeChange = (size: TLDefaultSizeStyle) => {
        setHighlightSize(size)
        editor.setStyleForNextShapes(DefaultSizeStyle, size)
    }

    /* ── 橡皮擦 handlers ── */
    const handleEraserToggle = () => {
        if (openPanel === 'eraser') { setOpenPanel(null); return }
        setTool('eraser')
        editor.setStyleForNextShapes(DefaultSizeStyle, eraserSize)
        setOpenPanel('eraser')
    }
    const handleEraserSizeChange = (size: TLDefaultSizeStyle) => {
        setEraserSize(size)
        editor.setStyleForNextShapes(DefaultSizeStyle, size)
    }

    /* ── Geo 形狀 handler ── */
    const setGeoTool = (geo: TLGeoShapeGeoStyle) => {
        setActiveGeo(geo)
        editor.setCurrentTool('geo')
        editor.setStyleForNextShapes(GeoShapeGeoStyle, geo)
        setOpenPanel(null)
    }

    /* ── 拖曳放下 ── */
    // `handleCardDrop` 宣告在本 effect 之後，且每次 render 都是新的 reference，
    // 直接放進依賴會踩到 TDZ、拿掉依賴又會永遠停在第一次 render 的版本
    // （它閉包了 openImageInput / createBoardCard，那兩個換人時拖放就會呼叫到舊的）。
    // 用一支「永遠指向最新版」的 ref 兩邊都解決：監聽只掛一次，執行時取當下的實作。
    const handleCardDropRef = useRef<(cardType: string, clientX: number, clientY: number) => void>(() => {})

    useEffect(() => {
        const handleDragEnd = (e: DragEvent) => {
            if (!draggingCardType.current) return
            handleCardDropRef.current(draggingCardType.current, e.clientX, e.clientY)
            draggingCardType.current = null
        }
        document.addEventListener('dragend', handleDragEnd)
        return () => document.removeEventListener('dragend', handleDragEnd)
    }, [])

    const handleCardDrop = (cardType: string, clientX: number, clientY: number) => {
        const pagePoint = editor.screenToPage({ x: clientX, y: clientY })
        const defaultProps: Record<string, Record<string, unknown>> = {
            text:    { type: 'text',    text: '', image: null, todos: [], url: '', linkEmbedUrl: null, state: 'idle', color: 'none', w: 240, h: 160 },
            todo:    { type: 'todo',    text: '', image: null, todos: [{ id: `todo_${Date.now()}`, text: '新任務', checked: false }], url: null, linkEmbedUrl: null, state: 'idle', color: 'none', w: 260, h: 200 },
            link:    { type: 'link',    text: '', image: null, todos: [], url: '', linkEmbedUrl: null, state: 'idle', color: 'none', w: 280, h: 200 },
            image:   { type: 'image',   text: '', image: null, todos: [], url: '', linkEmbedUrl: null, state: 'idle', color: 'none', w: 300, h: 200 },
            heading: { type: 'heading', text: '標題', image: null, todos: [], url: '', linkEmbedUrl: null, state: 'idle', color: 'none', w: 320, h: 60 },
            sticky:  { type: 'sticky',  text: '', image: null, todos: [], url: '', linkEmbedUrl: null, state: 'idle', color: 'yellow', w: 200, h: 200 },
        }
        if (cardType === 'color') {
            const ts = Date.now()
            editor.createShape({
                type: 'card', x: pagePoint.x - 140, y: pagePoint.y - 100,
                props: {
                    type: 'color', text: '', image: null, todos: [], url: '', linkEmbedUrl: null,
                    state: 'idle', color: 'none', cardStatus: 'none', priority: 'none', tags: [],
                    w: 280, h: 200,
                    swatches: [{ id: `sw_${ts}`, hex: '#3B82F6', name: '' }],
                },
            })
            return
        }
        if (cardType === 'image') { openImageInput(); return }
        if (cardType === 'board') { createBoardCard(); return }
        if (cardType === 'column') {
            const pp = editor.screenToPage({ x: clientX, y: clientY })
            editor.createShape({ type: 'frame', x: pp.x - 160, y: pp.y - 240, props: { w: 320, h: 480, name: '欄位' } })
            return
        }
        if (cardType === 'table') {
            const ts = Date.now()
            const cols = 3
            const headerRow = { id: `row_${ts}_0`, cells: Array.from({ length: cols }, (_, i) => ({ id: `cell_${ts}_0_${i}`, content: `欄位 ${i + 1}` })) }
            const dataRows = Array.from({ length: 3 }, (_, r) => ({ id: `row_${ts}_${r + 1}`, cells: Array.from({ length: cols }, (_, c) => ({ id: `cell_${ts}_${r + 1}_${c}`, content: '' })) }))
            const tableData = [headerRow, ...dataRows]
            const h = 40 + 3 * 36 + 32
            editor.createShape({ type: 'card', x: pagePoint.x - 200, y: pagePoint.y - 90, props: { type: 'table', text: '', image: null, todos: [], url: '', linkEmbedUrl: null, state: 'idle', color: 'none', cardStatus: 'none', priority: 'none', tags: [], w: 400, h, tableCols: cols, tableData } })
            return
        }
        const props = defaultProps[cardType]
        const w = (props?.w as number) ?? 240
        const h = (props?.h as number) ?? 160
        editor.createShape({ type: 'card', x: pagePoint.x - w / 2, y: pagePoint.y - h / 2, props })
    }
    handleCardDropRef.current = handleCardDrop

    /* ── 對齊 ── */
    const alignSelected = (direction: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') => {
        // 與右鍵選單共用同一份實作（RC24）
        const dir = direction === 'center' ? 'centerX' : direction === 'middle' ? 'centerY' : direction
        alignShapes(editor, editor.getSelectedShapeIds(), dir)
    }

    /* ── 重新整理（把選取的卡片打包成格狀）──
       用 tldraw 內建的 packShapes（potpack），不自己算格線：它會就地置中，
       不會把整批卡搬到別的地方去。 */
    const tidySelected = () => {
        const targets = resolveTidyTargets(editor.getSelectedShapeIds())
        if (!targets) {
            showToast('先選取 2 張以上的卡片再重新整理', 'info')
            return
        }
        editor.packShapes(targets as TLShapeId[], TIDY_GAP)
    }

    /* ── Theme tokens ── */
    const panelBg      = T.bgPanel
    const panelBorder  = `1px solid ${T.borderLight}`
    const dividerColor = T.borderLight
    const btnHover     = T.bgHover
    const btnActive    = T.accentBgStrong
    const btnColor     = T.textSecondary
    const btnActiveColor  = T.accent
    const alignMenuBg     = T.bgPanel
    const alignMenuBorder = T.borderLight

    const shared = {  btnHover, btnActive, btnColor, btnActiveColor }

    /* ── 工具清單 ──
       每顆按鈕一個 key；`menu` 是它收進「⋯ 更多」時那一列的長相（只有單擊就完成的按鈕才有，
       帶子選單的筆刷／螢光筆／橡皮擦／表格／對齊永遠留在列上，不收）。 */
    type Tool = { key: string; group: 'card' | 'draw' | 'arrange'; node: ReactNode; menu?: { icon: ReactNode; label: string; onClick: () => void; active?: boolean } }
    const cardBtn = (key: string, icon: ReactNode, label: string, cardType: CardType | 'column', onClick: () => void): Tool => ({
        key, group: 'card',
        node: <DraggableCardButton icon={icon} label={`${label}（拖曳或點擊）`} cardType={cardType} onClick={onClick} btnHover={btnHover} onDragStart={() => { draggingCardType.current = cardType }} onDragEnd={() => {}} />,
        menu: { icon, label, onClick },
    })
    const toolBtn = (key: string, icon: ReactNode, label: string, onClick: () => void, isActive: boolean, group: Tool['group'] = 'draw'): Tool => ({
        key, group,
        node: <SidebarButton icon={icon} label={label} onClick={onClick} isActive={isActive} {...shared} />,
        menu: { icon, label, onClick, active: isActive },
    })
    const pickTool = (tool: string) => () => { setTool(tool); setOpenPanel(null) }
    const tools: Tool[] = [
        // 卡片工具（左半）
        cardBtn('text', IcoTextCard, '文字卡片', 'text', createTextCard),
        cardBtn('image', IcoImageCard, '圖片卡片', 'image', openImageInput),
        cardBtn('todo', IcoTodoCard, '待辦卡片', 'todo', createTodoCard),
        cardBtn('link', IcoLinkCard, '連結卡片', 'link', createLinkCard),
        cardBtn('board', IcoBoardCard, '新白板', 'board', createBoardCard),
        cardBtn('column', IcoColumnCard, '欄位分組', 'column', createColumnCard),
        cardBtn('heading', IcoHeadingCard, '標題卡片', 'heading', createHeadingCard),
        cardBtn('sticky', IcoStickyCard, '便利貼', 'sticky', createStickyCard),
        { key: 'table', group: 'card', node: <TableCardButton createTableCard={createTableCard} btnHover={btnHover} onDragStart={() => { draggingCardType.current = 'table' }} onDragEnd={() => {}} /> },
        cardBtn('color', IcoColorCard, '顏色樣本', 'color', createColorCard),
        ...(createFileCard && canAttachFile() ? [{
            key: 'file', group: 'card' as const,
            node: <DraggableCardButton icon={IcoFileCard} label="上傳檔案（點擊）" cardType="file" onClick={createFileCard} btnHover={btnHover} onDragStart={() => {}} onDragEnd={() => {}} />,
            menu: { icon: IcoFileCard, label: '上傳檔案', onClick: createFileCard },
        }] : []),
        // 繪圖工具（右半）
        toolBtn('select', IcoSelect, '選取', pickTool('select'), currentTool === 'select'),
        toolBtn('hand', IcoHand, '手（平移）', pickTool('hand'), currentTool === 'hand'),
        { key: 'draw', group: 'draw', node: <DrawButton isOpen={openPanel === 'draw'} onToggle={handleDrawToggle} drawColor={drawColor} drawSize={drawSize} onColorChange={handleColorChange} onSizeChange={handleDrawSizeChange} isActive={currentTool === 'draw'} {...shared} /> },
        { key: 'highlight', group: 'draw', node: <HighlightButton isOpen={openPanel === 'highlight'} onToggle={handleHighlightToggle} highlightSize={highlightSize} onSizeChange={handleHighlightSizeChange} isActive={currentTool === 'highlight'} {...shared} /> },
        { key: 'eraser', group: 'draw', node: <EraserButton isOpen={openPanel === 'eraser'} onToggle={handleEraserToggle} eraserSize={eraserSize} onSizeChange={handleEraserSizeChange} isActive={currentTool === 'eraser'} {...shared} /> },
        toolBtn('line', IcoLine, '直線', pickTool('line'), currentTool === 'line'),
        toolBtn('rect', IcoRect, '矩形', () => setGeoTool('rectangle'), currentTool === 'geo' && activeGeo === 'rectangle'),
        toolBtn('circle', IcoCircle, '圓形', () => setGeoTool('ellipse'), currentTool === 'geo' && activeGeo === 'ellipse'),
        toolBtn('triangle', IcoTriangle, '三角形', () => setGeoTool('triangle'), currentTool === 'geo' && activeGeo === 'triangle'),
        toolBtn('arrow', IcoArrow, '箭頭', pickTool('arrow'), currentTool === 'arrow'),
        // 排列（對齊＋磁吸）
        { key: 'align', group: 'arrange', node: <AlignSubmenu onAlign={alignSelected} onTidy={tidySelected} alignMenuBg={alignMenuBg} alignMenuBorder={alignMenuBorder} btnHover={btnHover} /> },
        // 吸附本身是 tldraw editor 層做的，這顆只是把它的 isSnapMode 偏好露出來（hideUi 讓 tldraw 自己的偏好選單碰不到）
        toolBtn('snap', <Icon name="snap" size="md" />, snap ? '磁吸：開（點擊關閉）' : '磁吸：關（點擊開啟）', toggleSnap, snap, 'arrange'),
    ]

    const { visible, overflow } = planToolbar(
        tools.map(t => t.key), TOOLBAR_HIDE_ORDER,
        laneWidth - TOOLBAR_SIDE_MARGIN * 2,
        { slot: TOOLBAR_SLOT, fixed: TOOLBAR_FIXED, more: TOOLBAR_SLOT },
    )
    const shown = new Set(visible)
    const groups: Tool['group'][] = ['card', 'draw', 'arrange']
    const overflowTools = tools.filter(t => overflow.includes(t.key))
    const divider = <div style={{ width: 1, height: 24, background: dividerColor, margin: '0 6px', flexShrink: 0 }} />

    return (
        // 外層「跑道」：佔滿暫存區右邊到畫布右緣，只用來量寬度與置中，本身不擋滑鼠
        <div
            ref={laneRef}
            style={{
                position: 'absolute', left: leftInset, right: 0, bottom: 16,
                display: 'flex', justifyContent: 'center', pointerEvents: 'none', zIndex: Z_TOOL_SUBMENU,
            }}
        >
            <div
                ref={toolbarRef}
                role="toolbar"
                aria-label="白板工具"
                style={{
                    display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 2,
                    flexWrap: 'nowrap',
                    background: panelBg,
                    backdropFilter: 'blur(12px)',
                    borderRadius: 14,
                    padding: TOOLBAR_PADDING,
                    boxSizing: 'border-box',
                    boxShadow: T.shadowPanel,
                    border: panelBorder,
                    pointerEvents: 'auto',
                }}
                onDragOver={(e) => e.preventDefault()}
            >
                {groups.map((g, i) => (
                    <div key={g} style={{ display: 'contents' }}>
                        {i > 0 && divider}
                        {tools.filter(t => t.group === g && shown.has(t.key)).map(t => <div key={t.key} style={{ display: 'contents' }}>{t.node}</div>)}
                    </div>
                ))}

                {overflowTools.length > 0 && (
                    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                        <SidebarButton
                            icon={<span style={{ fontSize: 16, lineHeight: 1, letterSpacing: 1 }}>⋯</span>}
                            label={`更多工具（${overflowTools.length}）`}
                            onClick={() => setOpenPanel(p => p === 'more' ? null : 'more')}
                            isActive={openPanel === 'more' || overflowTools.some(t => t.group !== 'arrange' && t.menu?.active)}
                            {...shared}
                        />
                        {openPanel === 'more' && (
                            <div role="menu" aria-label="更多工具" style={{
                                position: 'absolute', bottom: 44, right: 0,
                                background: alignMenuBg, borderRadius: 10,
                                boxShadow: T.shadowLg, border: `1px solid ${alignMenuBorder}`,
                                padding: '4px 0', zIndex: Z_MODAL, minWidth: 160,
                            }}>
                                {overflowTools.map(t => t.menu && (
                                    <button
                                        key={t.key}
                                        role="menuitem"
                                        onClick={() => { t.menu!.onClick(); setOpenPanel(null) }}
                                        style={{
                                            display: 'flex', alignItems: 'center', gap: 10, width: '100%',
                                            padding: '7px 14px', border: 'none', cursor: 'pointer', fontSize: 13, textAlign: 'left', whiteSpace: 'nowrap',
                                            background: t.menu.active ? btnActive : 'transparent',
                                            color: t.menu.active ? btnActiveColor : T.textPrimary,
                                        }}
                                        onMouseEnter={e => { if (!t.menu!.active) e.currentTarget.style.background = btnHover }}
                                        onMouseLeave={e => { if (!t.menu!.active) e.currentTarget.style.background = 'transparent' }}
                                    >
                                        <span style={{ display: 'inline-flex', width: 16, color: T.textSecondary }}>{t.menu.icon}</span>
                                        {t.menu.label}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    )
}

/* ─── 下方工具列的尺寸（planToolbar 用；改按鈕大小時一起改） ─── */
const TOOLBAR_PADDING = 6
/** 一顆按鈕佔的寬度：36px 按鈕＋2px 間距 */
const TOOLBAR_SLOT = 38
/** 不隨按鈕數變的寬度：左右 padding 12＋邊框 2＋兩條分隔線各 13 */
const TOOLBAR_FIXED = TOOLBAR_PADDING * 2 + 2 + 13 * 2
/** 工具列離跑道左右邊緣至少留多少 */
const TOOLBAR_SIDE_MARGIN = 12
/**
 * 寬度不夠時依序收進「⋯ 更多」的按鈕（先收的排前面）。不在清單裡的永遠留在列上：
 * 選取、文字、待辦，以及帶子選單的筆刷／螢光筆／橡皮擦／表格／對齊（全收時 8 顆＋「⋯」＝382px）。
 * 視窗寬 1024、暫存區展開時跑道剩 532px，可放 11 顆＋「⋯」。
 */
const TOOLBAR_HIDE_ORDER = ['file', 'color', 'board', 'sticky', 'snap', 'triangle', 'circle', 'heading', 'column', 'line', 'arrow', 'rect', 'link', 'image', 'hand']
