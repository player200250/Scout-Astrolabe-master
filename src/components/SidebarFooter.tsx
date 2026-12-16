import { useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { SIDEBAR_COLLAPSED_WIDTH, Z_CLICK_AWAY, Z_MODAL, Z_MODAL_BACKDROP } from '../constants'
import type { PanelName } from '../hooks/usePanelState'
import { T } from '../theme/tokens'
import { useIsDark } from '../theme/ThemeContext'
import { Icon, type IconName } from './ui/icons'

interface SidebarFooterProps {
    onOpenPanel: (name: PanelName) => void
    onToggleTheme: () => void
    /** 收合（48px）時只留主題、設定、工具 3 顆，直排 */
    collapsed?: boolean
}

const TOOLS: { icon: IconName; label: string; panel: PanelName }[] = [
    { icon: 'command', label: '命令面板 (Ctrl+K)', panel: 'commandPalette' },
    { icon: 'dataSafety', label: '資料安全中心', panel: 'dataSafety' },
    { icon: 'cloudSync', label: '雲端同步', panel: 'cloudSync' },
    { icon: 'onboarding', label: '使用導覽', panel: 'onboarding' },
]

function FooterButton({ icon, title, onClick, collapsed, pressed }: {
    icon: IconName
    title: string
    onClick: () => void
    collapsed: boolean
    pressed?: boolean
}) {
    const bg = pressed ? T.bgHoverSoft : 'transparent'
    const size = collapsed ? 32 : 28
    return (
        <button
            onClick={onClick}
            title={title}
            aria-label={title}
            style={{
                width: size, height: size, borderRadius: collapsed ? 8 : 7, boxSizing: 'border-box', padding: 0,
                border: collapsed ? `1px solid ${T.borderLight}` : 'none',
                background: bg, cursor: 'pointer', color: collapsed ? T.textSecondary : T.textMuted,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}
            onMouseEnter={e => { e.currentTarget.style.background = T.bgHoverSoft }}
            onMouseLeave={e => { e.currentTarget.style.background = bg }}
        ><Icon name={icon} size="md" /></button>
    )
}

export function SidebarFooter({ onOpenPanel, onToggleTheme, collapsed = false }: SidebarFooterProps) {
    const isDark = useIsDark()
    const [toolsOpen, setToolsOpen] = useState(false)

    const toolsMenu = (position: CSSProperties) => (
        <>
            <div style={{ position: 'fixed', inset: 0, zIndex: Z_CLICK_AWAY }} onClick={() => setToolsOpen(false)} />
            <div style={{
                background: T.bgPanel,
                border: `1px solid ${T.borderLight}`,
                borderRadius: 10, padding: '4px 0',
                boxShadow: '0 4px 20px rgba(0,0,0,0.15)',
                minWidth: 160, ...position,
            }}>
                {TOOLS.map(({ icon, label, panel }) => (
                    <div
                        key={panel}
                        onClick={() => { setToolsOpen(false); onOpenPanel(panel) }}
                        style={{
                            padding: '7px 14px', cursor: 'pointer',
                            fontSize: 13, color: 'var(--text-primary)',
                            display: 'flex', alignItems: 'center', gap: 8,
                            borderRadius: 6,
                        }}
                        onMouseEnter={e => (e.currentTarget.style.background = T.bgHoverSoft)}
                        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                    >
                        <Icon name={icon} />{label}
                    </div>
                ))}
            </div>
        </>
    )

    const common = (<>
        <FooterButton collapsed={collapsed} icon={isDark ? 'themeLight' : 'themeDark'} title={isDark ? '切換亮色模式' : '切換暗色模式'} onClick={onToggleTheme} />
        <FooterButton collapsed={collapsed} icon="settings" title="設定" onClick={() => onOpenPanel('settings')} />
    </>)
    const toolsButton = <FooterButton collapsed={collapsed} icon="tools" title="工具" pressed={toolsOpen} onClick={() => setToolsOpen(v => !v)} />

    if (collapsed) {
        return (
            <div data-testid="sidebar-footer" style={{
                borderTop: '1px solid var(--border-light)', flexShrink: 0, padding: '8px 0',
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
            }}>
                {common}
                {toolsButton}
                {/* 掛到 body：側欄只有 48px 寬又 overflow hidden，選單留在裡面會被切掉 */}
                {toolsOpen && createPortal(toolsMenu({
                    position: 'fixed', right: SIDEBAR_COLLAPSED_WIDTH + 8, bottom: 8, zIndex: Z_MODAL,
                }), document.body)}
            </div>
        )
    }

    return (
        <div data-testid="sidebar-footer" style={{ borderTop: '1px solid var(--border-light)', flexShrink: 0, paddingBottom: 2 }}>
            <div style={{ display: 'flex', justifyContent: 'space-around', padding: '4px 12px' }}>
                <FooterButton collapsed={false} icon="filter" title="篩選卡片" onClick={() => onOpenPanel('filter')} />
                <FooterButton collapsed={false} icon="backup" title="自動備份" onClick={() => onOpenPanel('backup')} />
                <FooterButton collapsed={false} icon="hotkey" title="快捷鍵" onClick={() => onOpenPanel('hotkey')} />
                {common}
                <div style={{ position: 'relative' }}>
                    {toolsButton}
                    {toolsOpen && toolsMenu({ position: 'absolute', bottom: 34, right: 0, zIndex: Z_MODAL_BACKDROP })}
                </div>
            </div>
            {/* 版本號：以前 App 裡任何地方都看不到自己是哪一版，回報問題時只能去翻 package.json */}
            <div
                title={`Scout Astrolabe v${__APP_VERSION__}`}
                style={{ textAlign: 'center', fontSize: 10, color: 'var(--text-muted)', padding: '0 0 4px', userSelect: 'text' }}
            >v{__APP_VERSION__}</div>
        </div>
    )
}
