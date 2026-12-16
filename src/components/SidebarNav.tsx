// src/components/SidebarNav.tsx — 側邊欄功能區：常駐項目＋「更多」原地展開
// 規格：收件匣〈側邊欄精簡：常駐 4 項＋「更多」〉（2026-12-16）。要不要顯示、排在哪的判斷都在 utils/sidebarNav。
import { useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { T } from '../theme/tokens'
import { Z_CLICK_AWAY, Z_MODAL } from '../constants'
import { Icon, type IconName } from './ui/icons'
import { SectionLabel } from './SidebarSectionLabel'
import { layoutNav, type BadgeTone, type NavEntry, type NavId } from '../utils/sidebarNav'

export interface SidebarNavItem extends NavEntry {
    icon: IconName
    title: string
    onClick: () => void
}

interface SidebarNavProps {
    items: SidebarNavItem[]
    collapsed: boolean
    sidebarWidth: number
    pinned: NavId[]
    moreOpen: boolean
    onTogglePin: (id: NavId) => void
    onToggleMore: () => void
    /** 右鍵「自訂側邊欄…」→ 設定 › 外觀 */
    onCustomize: () => void
}

const TONE: Record<BadgeTone, string> = { red: T.badgeRed, orange: T.badgeOrange, gray: T.badgeGray }
const countText = (n: number) => n > 99 ? '99+' : String(n)
const MENU_WIDTH = 210
const MENU_HEIGHT = 36 * 2 + 10

const labelStyle = (active: boolean): CSSProperties => ({
    flex: 1, minWidth: 0, fontSize: 14, fontWeight: active ? 700 : 400,
    color: active ? T.accent : T.textPrimary,
    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
})

function RowBadge({ badge }: { badge: NonNullable<NavEntry['badge']> }) {
    return (
        <span style={{
            marginRight: 12, boxSizing: 'border-box', height: 20, minWidth: 20, padding: '0 6px',
            borderRadius: 999, background: TONE[badge.tone], color: '#fff',
            fontSize: 13, fontWeight: 700, lineHeight: '20px', textAlign: 'center', flexShrink: 0,
        }}>{countText(badge.count)}</span>
    )
}

/** 展開時的一列（功能列與「更多」共用外觀） */
function Row({ icon, active, label, title, right, onClick, onContextMenu, expanded }: {
    icon: IconName
    active: boolean
    label: string
    title: string
    right?: ReactNode
    onClick: () => void
    onContextMenu?: (e: MouseEvent<HTMLButtonElement>) => void
    expanded?: boolean
}) {
    const bg = active ? T.accentBg : 'transparent'
    return (
        <button
            onClick={onClick}
            onContextMenu={onContextMenu}
            title={title}
            aria-expanded={expanded}
            aria-current={active ? 'page' : undefined}
            style={{
                width: '100%', height: 36, display: 'flex', alignItems: 'center', padding: 0,
                border: 'none', borderLeft: `3px solid ${active ? T.accent : 'transparent'}`,
                background: bg, cursor: 'pointer', textAlign: 'left', flexShrink: 0,
            }}
            onMouseEnter={e => { if (!active) e.currentTarget.style.background = T.bgHover }}
            onMouseLeave={e => { e.currentTarget.style.background = bg }}
        >
            <span style={{ width: 40, display: 'flex', justifyContent: 'center', flexShrink: 0, color: active ? T.accent : T.textSecondary }}>
                <Icon name={icon} size="md" />
            </span>
            <span style={labelStyle(active)}>{label}</span>
            {right}
        </button>
    )
}

/** 10px 圓點＋2px 側欄底色外框（外框另外算，圓點本身就是 10px） */
function Dot({ color, label, testId, style }: { color: string; label?: string; testId: string; style: CSSProperties }) {
    return (
        <span data-testid={testId} role={label ? 'img' : undefined} aria-label={label} style={{
            width: 10, height: 10, boxSizing: 'content-box', flexShrink: 0, borderRadius: 999,
            background: color, border: `2px solid ${T.bgSidebar}`, pointerEvents: 'none', ...style,
        }} />
    )
}
const CORNER: CSSProperties = { position: 'absolute', top: -2, right: -2 }

/** 收合時的一顆圖示鈕 */
function IconButton({ icon, active, title, badge, dot, onClick, onContextMenu, expanded }: {
    icon: IconName
    active: boolean
    title: string
    badge?: NavEntry['badge']
    dot?: ReactNode
    onClick: () => void
    onContextMenu?: (e: MouseEvent<HTMLButtonElement>) => void
    expanded?: boolean
}) {
    const bg = active ? T.accentBg : 'transparent'
    return (
        <div style={{ position: 'relative' }}>
            <button
                onClick={onClick}
                onContextMenu={onContextMenu}
                title={title}
                aria-label={title}
                aria-expanded={expanded}
                style={{
                    width: 32, height: 32, borderRadius: 8, boxSizing: 'border-box', padding: 0,
                    border: `2px solid ${active ? T.accent : 'transparent'}`,
                    background: bg, cursor: 'pointer',
                    color: active ? T.accent : T.textSecondary,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}
                onMouseEnter={e => { if (!active) e.currentTarget.style.background = T.bgHover }}
                onMouseLeave={e => { e.currentTarget.style.background = bg }}
            ><Icon name={icon} size="md" /></button>
            {badge && (
                <span style={{
                    position: 'absolute', top: -6, right: -8, boxSizing: 'border-box',
                    height: 18, minWidth: 18, padding: '0 4px', borderRadius: 999,
                    background: TONE[badge.tone], color: '#fff', border: `2px solid ${T.bgSidebar}`,
                    fontSize: 13, fontWeight: 700, lineHeight: '14px', textAlign: 'center', pointerEvents: 'none',
                }}>{countText(badge.count)}</span>
            )}
            {!badge && dot}
        </div>
    )
}

export function SidebarNav({ items, collapsed, sidebarWidth, pinned, moreOpen, onTogglePin, onToggleMore, onCustomize }: SidebarNavProps) {
    const [menu, setMenu] = useState<{ id: NavId; y: number } | null>(null)
    const { top, more, hiddenActive, hiddenTone } = layoutNav(items, pinned, moreOpen)
    const moreIcon: IconName = moreOpen ? 'chevronDown' : 'chevronRight'
    const moreTitle = moreOpen ? '收起「更多」' : `展開「更多」（${more.length} 項）`
    const urgentDot = (style: CSSProperties) => hiddenTone && (
        <Dot testId="urgent-dot" color={TONE[hiddenTone]} label="「更多」裡有急的項目" style={style} />
    )

    // 展開、收合都能按右鍵
    const openMenu = (id: NavId) => (e: MouseEvent<HTMLButtonElement>) => {
        e.preventDefault()
        e.stopPropagation()
        const y = e.currentTarget.getBoundingClientRect().top
        setMenu({ id, y: Math.max(8, Math.min(y, window.innerHeight - MENU_HEIGHT - 8)) })
    }
    const menuPinned = !!menu && pinned.includes(menu.id)
    // 掛到 body：側欄有 backdrop-filter＋overflow hidden，留在裡面的 fixed 會以側欄為準、還會被切掉
    const menuNode = menu && createPortal(<>
        <div
            style={{ position: 'fixed', inset: 0, zIndex: Z_CLICK_AWAY }}
            onClick={() => setMenu(null)}
            onContextMenu={e => { e.preventDefault(); setMenu(null) }}
        />
        <div role="menu" style={{
            position: 'fixed', right: sidebarWidth + 8, top: menu.y, zIndex: Z_MODAL,
            width: MENU_WIDTH, boxSizing: 'border-box', padding: 4, borderRadius: 10,
            background: T.bgPanel, border: `1px solid ${T.borderMid}`, boxShadow: T.shadowLg,
        }}>
            <MenuItem
                icon={menuPinned ? 'unpin' : 'pin'} label={menuPinned ? '取消釘選' : '釘在上方（常駐）'}
                onClick={() => { onTogglePin(menu.id); setMenu(null) }}
            />
            <MenuItem icon="settings" label="自訂側邊欄…" onClick={() => { setMenu(null); onCustomize() }} />
        </div>
    </>, document.body)

    if (collapsed) {
        const button = (item: SidebarNavItem) => (
            <IconButton
                key={item.id} icon={item.icon} active={item.isActive} title={item.title}
                badge={item.badge} onClick={item.onClick} onContextMenu={openMenu(item.id)}
                // 收合時放不下「專注 24:31」，用一個點表示正在計時
                dot={item.note && <Dot testId="timer-dot" color={T.accent} style={CORNER} />}
            />
        )
        return (
            <div data-testid="sidebar-nav" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: '8px 0', borderBottom: `1px solid ${T.borderLight}`, flexShrink: 0 }}>
                {top.map(button)}
                {more.length > 0 && (<>
                    <div style={{ width: 28, height: 1, background: T.borderLight, margin: '2px 0' }} />
                    <IconButton
                        icon={moreIcon} active={!!hiddenActive} expanded={moreOpen} onClick={onToggleMore}
                        dot={urgentDot(CORNER)}
                        title={hiddenActive ? `更多 · ${hiddenActive.label}` : moreTitle}
                    />
                    {moreOpen && more.map(button)}
                </>)}
                {menuNode}
            </div>
        )
    }

    const row = (item: SidebarNavItem) => (
        <Row
            key={item.id} icon={item.icon} active={item.isActive} label={item.label} title={item.title}
            onClick={item.onClick}
            onContextMenu={openMenu(item.id)}
            right={item.badge ? <RowBadge badge={item.badge} /> : item.note ? (
                // 等寬數字，否則秒數跳動時整排字會左右抖
                <span style={{ marginRight: 12, fontSize: 13, color: item.notePaused ? T.textSecondary : T.accent, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{item.note}</span>
            ) : undefined}
        />
    )

    return (
        <div data-testid="sidebar-nav" style={{ flexShrink: 0, borderBottom: `1px solid ${T.borderLight}`, paddingBottom: 6 }}>
            <SectionLabel>功能</SectionLabel>
            {top.map(row)}
            {more.length > 0 && (
                <Row
                    icon={moreIcon} active={!!hiddenActive} title={moreTitle} expanded={moreOpen} onClick={onToggleMore}
                    label={hiddenActive ? `更多 · ${hiddenActive.label}` : '更多'}
                    right={hiddenTone ? urgentDot({ marginRight: 14 }) : (
                        <span style={{ marginRight: 12, fontSize: 13, color: T.textSecondary, flexShrink: 0 }}>{more.length}</span>
                    )}
                />
            )}
            {moreOpen && more.map(row)}
            {menuNode}
        </div>
    )
}

function MenuItem({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) {
    return (
        <button
            role="menuitem"
            onClick={onClick}
            style={{
                width: '100%', height: 36, display: 'flex', alignItems: 'center', gap: 8, padding: '0 10px',
                border: 'none', borderRadius: 6, background: 'transparent', cursor: 'pointer',
                color: T.textPrimary, fontSize: 14, textAlign: 'left',
            }}
            onMouseEnter={e => { e.currentTarget.style.background = T.bgHover }}
            onMouseLeave={e => { e.currentTarget.style.background = 'transparent' }}
        ><Icon name={icon} size="md" />{label}</button>
    )
}
