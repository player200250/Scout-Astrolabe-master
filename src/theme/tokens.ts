/**
 * Design Token 的型別安全取用介面（TD8）。
 *
 * 用法：`style={{ background: T.bgPanel, color: T.textPrimary }}`
 * 值本身是 `var(--…)` 字串，實際色值由 tokens.css 依 <html data-theme> 決定，
 * 所以元件**不需要知道現在是不是暗色模式**——別再寫 `isDark ? '#1e293b' : '#fff'`。
 *
 * 要新增 token：tokens.css 兩個區塊（:root / [data-theme="dark"]）各加一行，這裡加對應鍵。
 */
export const T = {
    // 表面
    bgCanvas: 'var(--bg-canvas)',
    bgDot: 'var(--bg-dot)',
    bgApp: 'var(--bg-app)',
    bgPanel: 'var(--bg-panel)',
    bgCard: 'var(--bg-card)',
    bgSidebar: 'var(--bg-sidebar)',
    bgHover: 'var(--bg-hover)',
    bgCardHover: 'var(--bg-card-hover)',
    bgHoverSoft: 'var(--bg-hover-soft)',
    bgMuted: 'var(--bg-muted)',
    bgOverlay: 'var(--bg-overlay)',
    bgActive: 'var(--bg-active)',
    textOnActive: 'var(--text-on-active)',

    // 邊框
    borderLight: 'var(--border-light)',
    borderMid: 'var(--border-mid)',

    // 文字
    textPrimary: 'var(--text-primary)',
    textSecondary: 'var(--text-secondary)',
    textMuted: 'var(--text-muted)',

    // 強調色
    accent: 'var(--accent)',
    accentBg: 'var(--accent-bg)',
    accentBgStrong: 'var(--accent-bg-strong)',
    accentBorder: 'var(--accent-border)',

    // 狀態色
    danger: 'var(--danger)',
    dangerText: 'var(--danger-text)',
    dangerBg: 'var(--danger-bg)',
    dangerBgSoft: 'var(--danger-bg-soft)',
    dangerBorder: 'var(--danger-border)',
    warn: 'var(--warn)',
    warnBg: 'var(--warn-bg)',
    successBg: 'var(--success-bg)',

    // 數字徽章底（白字）
    badgeRed: 'var(--badge-red)',
    badgeOrange: 'var(--badge-orange)',
    badgeGray: 'var(--badge-gray)',
    folderAccent: 'var(--folder-accent)',

    // 任務中心時間分組
    dueOverdue: 'var(--due-overdue)',
    dueOverdueTagBg: 'var(--due-overdue-tag-bg)',
    dueOverdueTagText: 'var(--due-overdue-tag-text)',
    dueOverdueDrop: 'var(--due-overdue-drop)',
    dueToday: 'var(--due-today)',
    dueTodayTagBg: 'var(--due-today-tag-bg)',
    dueTodayTagText: 'var(--due-today-tag-text)',
    dueTodayDrop: 'var(--due-today-drop)',
    dueWeek: 'var(--due-week)',
    dueWeekTagBg: 'var(--due-week-tag-bg)',
    dueWeekTagText: 'var(--due-week-tag-text)',
    dueWeekDrop: 'var(--due-week-drop)',
    dueLater: 'var(--due-later)',
    dueLaterTagBg: 'var(--due-later-tag-bg)',
    dueLaterTagText: 'var(--due-later-tag-text)',
    dueLaterDrop: 'var(--due-later-drop)',
    dueNone: 'var(--due-none)',
    dueNoneDrop: 'var(--due-none-drop)',

    // 陰影
    shadowHairline: 'var(--shadow-hairline)',
    shadowSm: 'var(--shadow-sm)',
    shadowMd: 'var(--shadow-md)',
    shadowLg: 'var(--shadow-lg)',
    shadowXl: 'var(--shadow-xl)',
    shadowModal: 'var(--shadow-modal)',
    shadowUp: 'var(--shadow-up)',
    ringSubtle: 'var(--ring-subtle)',
    shadowPanel: 'var(--shadow-panel)',

    // 圓角
    radiusSm: 'var(--radius-sm)',
    radiusCard: 'var(--radius-card)',

    // 收件匣（開發 5）
    inboxDetailBg: 'var(--inbox-detail-bg)',
    inboxListBg: 'var(--inbox-list-bg)',
    inboxBorder: 'var(--inbox-border)',
    inboxTitle: 'var(--inbox-title)',
    inboxBody: 'var(--inbox-body)',
    inboxMuted: 'var(--inbox-muted)',
    inboxSelected: 'var(--inbox-selected)',
    inboxHover: 'var(--inbox-hover)',
    inboxDanger: 'var(--inbox-danger)',
    inboxKeepBg: 'var(--inbox-keep-bg)',
    inboxKeepText: 'var(--inbox-keep-text)',
    inboxPrimary: 'var(--inbox-primary)',
    inboxTag: 'var(--inbox-tag)',
} as const

export type TokenName = keyof typeof T
