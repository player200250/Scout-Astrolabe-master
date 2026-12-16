// src/components/TaskCenter.tsx — 任務中心（全螢幕五欄看板）
//
// 原本是右側 360px 抽屜＋分頁；改成全螢幕後五個時間分組直接攤成五欄，分頁就不需要了。
// 「無截止日」是第五欄，預設收成窄條（項目多又不急），點開才展開、會記住；已完成預設藏起來。
// 右上可切「依資料夾」：一組一欄（分組見 utils/taskFolders）；左邊資料夾清單兩種模式都能篩選。
import { useState, useEffect, useMemo, useRef, useLayoutEffect, type CSSProperties, type ReactNode } from 'react'
import type { BoardRecord } from '../db'
import { getTodayStr, getWeekLaterStr, formatDueDate } from '../utils/date'
import { scanBoards, type TaskItem } from '../utils/todoScan'
import { GROUP_ORDER, getGroupKey, groupTasks, dropTargetDate, type GroupKey } from '../utils/taskCenterBoard'
import { groupKeyByBoard, listTaskGroups, folderColumns, countMatches, type TaskFolderColumn, type TaskFolderGroup } from '../utils/taskFolders'

import { FullscreenPanel } from './ui/FullscreenPanel'
import { T } from '../theme/tokens'
import { Icon } from './ui/icons'
import type { IconName } from './ui/icons'

/** 欄寬下限：240 × 5 = 1200。視窗再窄就整排橫向捲動，不把欄擠扁。 */
const COLUMN_MIN_WIDTH = 240
/** 「無截止日」收起時的窄條寬度 */
const COLLAPSED_WIDTH = 44
const NODUE_COLLAPSED_KEY = 'taskcenter-nodue-collapsed'

/** 「無截止日」預設收起（項目多、又不急）；記住上次的開合。 */
function readNoDueCollapsed(): boolean {
    try { return localStorage.getItem(NODUE_COLLAPSED_KEY) !== 'false' } catch { return true }
}

const VIEW_KEY = 'taskcenter-view'
const RAIL_COLLAPSED_KEY = 'taskcenter-rail-collapsed'
type TaskView = 'time' | 'folder'

const readKey = (key: string) => { try { return localStorage.getItem(key) } catch { return null } }
const writeKey = (key: string, value: string) => { try { localStorage.setItem(key, value) } catch { /* empty */ } }

// 五個分組是同一條時間軸上的刻度，圖示走同一族（Alarm→Calendar*→Inbox）。
const GROUP_CONFIG: Record<GroupKey, { icon: IconName; label: string; color: string; tagBg: string; tagText: string; drop: string }> = {
    overdue:   { icon: 'dueOverdue', label: '已逾期',   color: T.dueOverdue, tagBg: T.dueOverdueTagBg, tagText: T.dueOverdueTagText, drop: T.dueOverdueDrop },
    today:     { icon: 'dueToday',   label: '今天',     color: T.dueToday,   tagBg: T.dueTodayTagBg,   tagText: T.dueTodayTagText,   drop: T.dueTodayDrop },
    week:      { icon: 'dueWeek',    label: '7 天內',   color: T.dueWeek,    tagBg: T.dueWeekTagBg,    tagText: T.dueWeekTagText,    drop: T.dueWeekDrop },
    later:     { icon: 'dueLater',   label: '之後',     color: T.dueLater,   tagBg: T.dueLaterTagBg,   tagText: T.dueLaterTagText,   drop: T.dueLaterDrop },
    // 無截止日沒有標籤，標籤色只是補齊型別
    noduedate: { icon: 'dueNone',    label: '無截止日', color: T.dueNone,    tagBg: T.dueLaterTagBg,   tagText: T.dueLaterTagText,   drop: T.dueNoneDrop },
}

interface TaskCardProps {
    item: TaskItem
    todayStr: string
    weekStr: string
    onJump: (boardId: string, shapeId: string, x: number, y: number) => void
    onFocus?: (item: TaskItem) => void
    /** 暫緩這項（⏸）。有給才顯示按鈕 */
    onPause?: (item: TaskItem) => void
    /** 有給才可拖（拖到別欄＝改到期日） */
    onDragStart?: (item: TaskItem) => void
    onDragEnd?: () => void
    isDragging?: boolean
    /** 欄名就是這塊白板時不重複顯示白板標籤 */
    hideBoard?: boolean
}

export function TaskCard({ item, todayStr, weekStr, onJump, onFocus, onPause, onDragStart, onDragEnd, isDragging, hideBoard }: TaskCardProps) {
    // 已完成的日期一律用「之後」的灰色，不然過期的紅標看起來像還沒做
    const config = GROUP_CONFIG[item.checked ? 'later' : getGroupKey(item.dueDate || undefined, todayStr, weekStr)]
    // 長文字：兩行截斷時才出現「展開」；只展開這一項，不跳白板
    const textRef = useRef<HTMLDivElement>(null)
    const [expanded, setExpanded] = useState(false)
    const [truncated, setTruncated] = useState(false)
    useLayoutEffect(() => {
        const el = textRef.current
        if (!el || expanded) return
        const check = () => setTruncated(el.scrollHeight > el.clientHeight + 1)
        check()
        if (typeof ResizeObserver === 'undefined') return
        const ro = new ResizeObserver(check)
        ro.observe(el)
        return () => ro.disconnect()
    }, [expanded, item.todoText])

    return (
        <div
            onClick={() => onJump(item.boardId, item.shapeId, item.x, item.y)}
            title={item.todoText}
            draggable={!!onDragStart}
            onDragStart={onDragStart ? e => {
                // Chromium 沒 setData 不會開始拖
                e.dataTransfer.setData('text/plain', item.todoText)
                e.dataTransfer.effectAllowed = 'move'
                onDragStart(item)
            } : undefined}
            onDragEnd={onDragEnd}
            style={{
                padding: '9px 10px', cursor: 'pointer',
                opacity: isDragging ? 0.4 : 1,
                background: T.bgCard, borderRadius: 8,
                border: `1px solid ${T.borderLight}`,
                display: 'flex', flexDirection: 'column', gap: 6,
                transition: 'background 0.1s',
            }}
            onMouseEnter={e => { e.currentTarget.style.background = T.bgCardHover }}
            onMouseLeave={e => { e.currentTarget.style.background = T.bgCard }}
        >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                <div style={{
                    width: 14, height: 14, borderRadius: 3,
                    border: `1.5px solid ${item.checked ? '#bbb' : '#d0d0d0'}`,
                    background: item.checked ? '#bbb' : 'transparent',
                    flexShrink: 0, marginTop: 3,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                    {item.checked && <span style={{ color: 'white', display: 'flex' }}><Icon name="check" /></span>}
                </div>
                {/* 最多兩行：欄窄，只放一行常看不出是哪一項。被截斷時下方有「展開」 */}
                <div ref={textRef} data-testid="task-text" style={{
                    flex: 1, minWidth: 0, fontSize: 14, lineHeight: 1.45,
                    color: item.checked ? '#aaa' : T.textPrimary,
                    textDecoration: item.checked ? 'line-through' : 'none',
                    ...(expanded ? {} : {
                        display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                    }),
                    wordBreak: 'break-word', overflowWrap: 'anywhere',
                }}>
                    {item.todoText}
                </div>
                {item.dueDate && (
                    <span data-testid="task-due" style={{
                        fontSize: 13, fontWeight: 500,
                        color: config.tagText, background: config.tagBg,
                        borderRadius: 5, padding: '1px 7px', flexShrink: 0, whiteSpace: 'nowrap',
                    }}>
                        {formatDueDate(item.dueDate, todayStr)}
                    </span>
                )}
            </div>
            {/* 白板標籤至少留 96px（名字更短就照名字寬）；放不下時右邊整組按鈕換到第二行 */}
            <div style={{ fontSize: 13, color: T.textMuted, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', minWidth: 0 }}>
                {!hideBoard && <span style={{ flex: '1 1 96px', minWidth: 0, maxWidth: 'max-content', display: 'flex' }}><span
                    title={item.boardName}
                    data-testid="task-board"
                    style={{
                        minWidth: 0,
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                        fontSize: 13, lineHeight: 1.5, maxWidth: 150,
                        color: T.accent, background: T.accentBg,
                        border: `1px solid ${T.accentBorder}`,
                        borderRadius: 4, padding: '1px 6px',
                    }}
                >{item.boardName}</span></span>}
                {item.focusCount > 0 && (
                    <span title={`跑完 ${item.focusCount} 個番茄`} style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                        <Icon name="pomodoro" />{item.focusCount}
                    </span>
                )}
                <span style={{ marginLeft: 'auto', flexShrink: 0, display: 'flex', gap: 6, alignItems: 'center' }}>
                    {(truncated || expanded) && (
                        <button
                            onClick={e => { e.stopPropagation(); setExpanded(v => !v) }}
                            style={{
                                fontSize: 13, height: 26, color: T.textMuted, background: 'none',
                                border: 'none', padding: '0 2px', cursor: 'pointer', flexShrink: 0,
                            }}
                        >{expanded ? '收起' : '展開'}</button>
                    )}
                    {onPause && !item.checked && (
                        <button
                            title="暫緩：先收起來，之後在週回顧「將來／也許」再看"
                            onClick={e => { e.stopPropagation(); onPause(item) }}
                            style={{
                                height: 26, fontSize: 13, color: T.textSecondary, background: 'transparent',
                                border: `1px solid ${T.borderLight}`, borderRadius: 6,
                                padding: '0 9px', cursor: 'pointer', flexShrink: 0,
                            }}
                        >暫緩</button>
                    )}
                    {onFocus && !item.checked && (
                        // 常駐：原本只在 hover 時出現，驗收發現要先捲動才叫得出來。
                        <button
                            title="綁這項開始專注"
                            onClick={e => { e.stopPropagation(); onFocus(item) }}
                            style={{
                                height: 26, fontSize: 13, color: T.accent, background: T.accentBg,
                                border: `1px solid ${T.accentBorder}`, borderRadius: 6,
                                padding: '0 9px', cursor: 'pointer', flexShrink: 0,
                            }}
                        >專注</button>
                    )}
                </span>
            </div>
        </div>
    )
}

/** 底部「⏸ 暫緩中 N 項」：平常收起，點了才展開；每項可「▶ 恢復」 */
function PausedDrawer({ items, open, onToggle, onJump, onResume }: {
    items: TaskItem[]
    open: boolean
    onToggle: () => void
    onJump: (boardId: string, shapeId: string, x: number, y: number) => void
    onResume?: (item: TaskItem) => void
}) {
    return (
        <div data-testid="paused-drawer" style={{ flexShrink: 0, borderTop: `1px solid ${T.borderLight}`, padding: '6px 16px 10px' }}>
            <button
                onClick={onToggle}
                style={{
                    display: 'inline-flex', alignItems: 'center', gap: 6,
                    background: 'none', border: 'none', cursor: 'pointer', padding: '4px 0',
                    fontSize: 13, color: T.textMuted,
                }}
            >
                <Icon name="pause" />暫緩中 {items.length} 項{open ? '（收起）' : ''}
            </button>
            {open && (
                <div style={{ maxHeight: 220, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4, marginTop: 4 }}>
                    {items.map(item => (
                        <div key={itemKey(item)} style={{
                            display: 'flex', alignItems: 'center', gap: 10, padding: '6px 10px',
                            borderRadius: 8, background: T.bgCard, border: `1px solid ${T.borderLight}`,
                        }}>
                            <span
                                title={item.todoText}
                                onClick={() => onJump(item.boardId, item.shapeId, item.x, item.y)}
                                style={{ flex: 1, minWidth: 0, fontSize: 14, color: T.textSecondary, cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                            >⏸ {item.todoText}</span>
                            <span style={{ fontSize: 13, color: T.textMuted, flexShrink: 0, maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.boardName}</span>
                            {onResume && (
                                <button
                                    onClick={() => onResume(item)}
                                    style={{
                                        display: 'inline-flex', alignItems: 'center', gap: 3, flexShrink: 0,
                                        fontSize: 13, color: T.accent, background: T.accentBg,
                                        border: `1px solid ${T.accentBorder}`, borderRadius: 6,
                                        padding: '2px 8px', cursor: 'pointer',
                                    }}
                                ><Icon name="play" />恢復</button>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    )
}

interface TaskCenterProps {
    boards: BoardRecord[]
    onJump: (boardId: string, shapeId: string, x: number, y: number) => void
    onClose: () => void
    /** 綁這項開番茄鐘 */
    onFocus?: (item: TaskItem) => void
    /** 卡片拖到別欄：改到期日（null＝清掉），並清掉排好的時段 */
    onMove?: (item: TaskItem, dueDate: string | null) => void
    /** 暫緩／恢復（⏸／▶） */
    onPause?: (item: TaskItem) => void
    onResume?: (item: TaskItem) => void
}

const itemKey = (t: TaskItem) => `${t.boardId}_${t.shapeId}_${t.todoId}`

/** 右上「依時間｜依資料夾」 */
function ViewSwitch({ view, onChange }: { view: TaskView; onChange: (v: TaskView) => void }) {
    return (
        <div role="group" aria-label="排列方式" style={{ display: 'flex', padding: 2, border: `1px solid ${T.borderMid}`, borderRadius: 9, background: T.bgApp, flexShrink: 0 }}>
            {([['time', '依時間'], ['folder', '依資料夾']] as const).map(([v, label]) => {
                const on = view === v
                return (
                    <button
                        key={v} onClick={() => onChange(v)} aria-pressed={on}
                        style={{
                            height: 30, padding: '0 14px', border: 'none', borderRadius: 7, cursor: 'pointer',
                            fontSize: 13, whiteSpace: 'nowrap', fontWeight: on ? 700 : 400,
                            // 固定藍底白字（對比 5.2）：深色的 accent 太淺，白字看不清
                            background: on ? '#2563eb' : 'transparent', color: on ? '#fff' : T.textPrimary,
                        }}
                    >{label}</button>
                )
            })}
        </div>
    )
}

/** 左邊資料夾清單：點了篩選，兩種模式都有效；可收成 44px 細條 */
function FolderRail({ groups, total, matches, selected, onSelect, collapsed, onToggle }: {
    groups: TaskFolderGroup[]
    total: number
    /** 搜尋中：各組符合的數量（數字改成符合數，0 的變淡）；沒搜尋＝null */
    matches: Map<string, number> | null
    selected: TaskFolderGroup | null
    onSelect: (key: string | null) => void
    collapsed: boolean
    onToggle: () => void
}) {
    const shell: CSSProperties = {
        flex: `0 0 ${collapsed ? COLLAPSED_WIDTH : 200}px`, boxSizing: 'border-box',
        background: T.bgSidebar, borderRight: `1px solid ${T.borderLight}`, overflowY: 'auto',
    }
    if (collapsed) {
        return (
            <nav aria-label="資料夾" style={shell}>
                <button
                    onClick={onToggle} title="展開資料夾清單"
                    style={{
                        width: '100%', height: '100%', border: 'none', background: 'transparent', cursor: 'pointer',
                        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '14px 0 0',
                        color: T.textSecondary, fontSize: 13,
                    }}
                >
                    <span style={{ fontSize: 15 }}>›</span>
                    <span style={{ writingMode: 'vertical-rl', letterSpacing: 2 }}>資料夾</span>
                    <span style={{ writingMode: 'vertical-rl', letterSpacing: 1, color: T.accent, fontWeight: 700 }}>{selected?.name ?? '全部'}</span>
                </button>
            </nav>
        )
    }
    const row = (key: string | null, name: string, count: number) => {
        const on = (selected?.key ?? null) === key
        const n = !matches ? count
            : key === null ? [...matches.values()].reduce((a, b) => a + b, 0)
            : matches.get(key) ?? 0
        return (
            <button
                key={key ?? 'all'} onClick={() => onSelect(key)} title={name} aria-pressed={on}
                style={{
                    width: '100%', height: 34, display: 'flex', alignItems: 'center', gap: 8, padding: '0 12px 0 9px',
                    border: 'none', borderLeft: `3px solid ${on ? T.accent : 'transparent'}`, cursor: 'pointer', textAlign: 'left',
                    background: on ? T.accentBg : 'transparent', color: on ? T.accent : T.textPrimary,
                    fontSize: 14, fontWeight: on ? 700 : 400, opacity: matches && n === 0 ? 0.45 : 1,
                }}
                onMouseEnter={e => { if (!on) e.currentTarget.style.background = T.bgHover }}
                onMouseLeave={e => { e.currentTarget.style.background = on ? T.accentBg : 'transparent' }}
            >
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
                <span style={{ fontSize: 13, color: on ? T.accent : T.textSecondary }}>{n}</span>
            </button>
        )
    }
    const section = (title: string, list: TaskFolderGroup[]) => list.length > 0 && (<>
        <div style={{ fontSize: 13, color: T.textSecondary, padding: '12px 12px 4px' }}>{title}</div>
        {list.map(g => row(g.key, g.name, g.count))}
    </>)
    return (
        <nav aria-label="資料夾" style={shell}>
            <div style={{ display: 'flex', alignItems: 'center', padding: '12px 8px 6px 12px' }}>
                <span style={{ flex: 1, fontSize: 13, fontWeight: 700, color: T.textSecondary }}>資料夾</span>
                <button
                    onClick={onToggle} title="收合資料夾清單"
                    style={{
                        width: 28, height: 28, borderRadius: 6, border: `1px solid ${T.borderLight}`, padding: 0,
                        background: 'transparent', color: T.textSecondary, fontSize: 15, cursor: 'pointer',
                    }}
                >‹</button>
            </div>
            {row(null, '全部', total)}
            {section('資料夾', groups.filter(g => g.isFolder))}
            {section('沒有資料夾的白板', groups.filter(g => !g.isFolder))}
            <p style={{ margin: '14px 12px 12px', fontSize: 13, lineHeight: 1.6, color: T.textSecondary }}>
                白板放在哪個資料夾，待辦就歸哪組；沒有資料夾的白板各自一組。
            </p>
        </nav>
    )
}

/** 依資料夾的一欄：有日期的列出來，沒日期的收在欄底（開合與「無截止日」窄條共用）。不能拖曳改期。 */
function FolderColumn({ column, noDueCollapsed, onToggleNoDue, renderCard }: {
    column: TaskFolderColumn
    noDueCollapsed: boolean
    onToggleNoDue: () => void
    renderCard: (item: TaskItem, hideBoard: boolean) => ReactNode
}) {
    const { group, dated, undated, done } = column
    const items = noDueCollapsed ? dated : [...dated, ...undated]
    return (
        <section data-testid={`group-${group.key}`} style={{
            flex: `1 0 ${COLUMN_MIN_WIDTH}px`, minWidth: COLUMN_MIN_WIDTH, minHeight: 0,
            display: 'flex', flexDirection: 'column', background: T.bgSidebar, borderRadius: 10,
            border: `1px solid ${T.borderLight}`,
            borderTop: `3px solid ${group.isFolder ? T.folderAccent : T.borderMid}`,
        }}>
            <header style={{ padding: '10px 12px 8px', flexShrink: 0, display: 'flex', alignItems: 'baseline', gap: 8 }}>
                <span title={group.name} style={{ minWidth: 0, fontSize: 14, fontWeight: 700, color: T.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {group.isFolder ? '▸ ' : ''}{group.name}
                </span>
                <span style={{ fontSize: 13, color: T.textSecondary }}>{dated.length + undated.length}</span>
                {!noDueCollapsed && undated.length > 0 && (
                    <button onClick={onToggleNoDue} title="收起無截止日" style={{ marginLeft: 'auto', flexShrink: 0, border: 'none', background: 'none', padding: 0, cursor: 'pointer', color: T.textSecondary, fontSize: 13 }}>收起 ›</button>
                )}
            </header>
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 8px 8px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {items.map(item => renderCard(item, !group.isFolder))}
                {noDueCollapsed && undated.length > 0 && (
                    <button onClick={onToggleNoDue} style={{
                        marginTop: 2, height: 34, flexShrink: 0, borderRadius: 8, border: `1px dashed ${T.borderMid}`,
                        background: 'transparent', color: T.textSecondary, fontSize: 13, cursor: 'pointer',
                    }}>＋ 無截止日 {undated.length} 項</button>
                )}
                {done.length > 0 && (<>
                    <div style={{ borderTop: `1px solid ${T.borderLight}`, marginTop: 6, paddingTop: 8, fontSize: 13, color: T.textSecondary }}>已完成 {done.length}</div>
                    {done.map(item => renderCard(item, !group.isFolder))}
                </>)}
            </div>
        </section>
    )
}

export function TaskCenter({ boards, onJump, onClose, onFocus, onMove, onPause, onResume }: TaskCenterProps) {
    const [query, setQuery] = useState('')
    const [showDone, setShowDone] = useState(false)
    const [dragging, setDragging] = useState<TaskItem | null>(null)
    const [overKey, setOverKey] = useState<GroupKey | null>(null)
    const [pausedOpen, setPausedOpen] = useState(false)
    const [noDueCollapsed, setNoDueCollapsedState] = useState(readNoDueCollapsed)
    const setNoDueCollapsed = (v: boolean) => {
        setNoDueCollapsedState(v)
        writeKey(NODUE_COLLAPSED_KEY, String(v))
    }
    const [view, setViewState] = useState<TaskView>(() => readKey(VIEW_KEY) === 'folder' ? 'folder' : 'time')
    const setView = (v: TaskView) => { setViewState(v); writeKey(VIEW_KEY, v) }
    const [railCollapsed, setRailCollapsed] = useState(() => readKey(RAIL_COLLAPSED_KEY) === 'true')
    const toggleRail = () => { setRailCollapsed(!railCollapsed); writeKey(RAIL_COLLAPSED_KEY, String(!railCollapsed)) }
    const [selectedKey, setSelectedKey] = useState<string | null>(null)

    const todayStr = getTodayStr()
    const weekStr = getWeekLaterStr()

    const allItems = useMemo(() => scanBoards(boards), [boards])
    const groups = useMemo(() => listTaskGroups(allItems, boards, showDone), [allItems, boards, showDone])
    const matches = useMemo(() => query.trim() ? countMatches(allItems, boards, query) : null, [allItems, boards, query])
    // 選中的組消失（做完、暫緩、白板封存）就回到「全部」
    const selected = groups.find(g => g.key === selectedKey) ?? null
    const shownKey = selected?.key
    const shownItems = useMemo(() => {
        if (!shownKey) return allItems
        const byBoard = groupKeyByBoard(boards)
        return allItems.filter(t => byBoard.get(t.boardId)?.key === shownKey)
    }, [allItems, boards, shownKey])
    const columns = useMemo(
        () => groupTasks(shownItems, query, showDone, todayStr, weekStr),
        [shownItems, query, showDone, todayStr, weekStr],
    )
    const folderCols = useMemo(
        () => view === 'folder' ? folderColumns(shownItems, boards, groups, query, showDone) : [],
        [view, shownItems, boards, groups, query, showDone],
    )

    const pausedItems = useMemo(() => allItems.filter(t => t.paused), [allItems])
    const overdueCount = allItems.filter(t => !t.checked && !t.paused && getGroupKey(t.dueDate || undefined, todayStr, weekStr) === 'overdue').length
    const totalActive   = allItems.filter(t => !t.checked && !t.paused).length
    const totalComplete = allItems.filter(t => t.checked).length

    useEffect(() => {
        const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
        window.addEventListener('keydown', handler)
        return () => window.removeEventListener('keydown', handler)
    }, [onClose])

    return (
        <FullscreenPanel
            title="任務中心"
            titleIcon="taskCenter"
            badge={<span style={{ fontSize: 13, color: T.textSecondary }}>{`待辦 ${totalActive} · 已完成 ${totalComplete}${overdueCount > 0 ? ` · ${overdueCount} 逾期` : ''}`}</span>}
            onClose={onClose}
            padded={false}
            headerContent={(
                <div style={{ maxWidth: 420, margin: '0 auto', position: 'relative' }}>
                    <input
                        type="text"
                        value={query}
                        onChange={e => setQuery(e.target.value)}
                        placeholder="搜尋待辦、白板…"
                        autoFocus
                        style={{
                            width: '100%', height: 34, borderRadius: 8,
                            border: `1px solid ${T.borderMid}`,
                            background: T.bgApp, color: T.textPrimary,
                            padding: query ? '0 32px 0 12px' : '0 12px',
                            fontSize: 13, outline: 'none', boxSizing: 'border-box',
                        }}
                    />
                    {query && (
                        <button
                            onClick={() => setQuery('')}
                            title="清除搜尋"
                            style={{
                                position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)',
                                background: 'transparent', border: 'none', cursor: 'pointer',
                                color: T.textMuted, padding: 2, display: 'flex',
                            }}
                        ><Icon name="close" /></button>
                    )}
                </div>
            )}
            headerActions={(<>
                <ViewSwitch view={view} onChange={setView} />
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: T.textSecondary, cursor: 'pointer', userSelect: 'none', flexShrink: 0 }}>
                    <input type="checkbox" checked={showDone} onChange={e => setShowDone(e.target.checked)} />
                    顯示已完成
                </label>
            </>)}
        >
            <div style={{ height: '100%', display: 'flex' }}>
            <FolderRail
                groups={groups} total={totalActive} matches={matches} selected={selected} onSelect={setSelectedKey}
                collapsed={railCollapsed} onToggle={toggleRail}
            />
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
            <div style={{
                flex: 1, minHeight: 0, boxSizing: 'border-box',
                display: 'flex', gap: 12, padding: 16,
                overflowX: 'auto', overflowY: 'hidden',
            }}>
                {view === 'folder' && (folderCols.length > 0 ? folderCols.map(col => (
                    <FolderColumn
                        key={col.group.key} column={col}
                        noDueCollapsed={noDueCollapsed} onToggleNoDue={() => setNoDueCollapsed(!noDueCollapsed)}
                        renderCard={(item, hideBoard) => (
                            <TaskCard
                                key={itemKey(item)} item={item} todayStr={todayStr} weekStr={weekStr} hideBoard={hideBoard}
                                onJump={onJump} onFocus={onFocus} onPause={onPause}
                            />
                        )}
                    />
                )) : (
                    <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, color: T.textSecondary }}>
                        {query.trim() ? '沒有符合的待辦' : '沒有待辦'}
                    </div>
                ))}
                {view === 'time' && GROUP_ORDER.map(key => {
                    const config = GROUP_CONFIG[key]
                    const items = columns[key]
                    const target = dropTargetDate(key, todayStr, weekStr)
                    // 可放＝拖曳中、這欄有合理日期、且不是原本那欄
                    const canDrop = !!dragging && target !== undefined
                        && getGroupKey(dragging.dueDate || undefined, todayStr, weekStr) !== key
                    const isOver = canDrop && overKey === key
                    // 收起只是藏起來：數字照算、拖卡到窄條上一樣能清掉到期日
                    const collapsed = key === 'noduedate' && noDueCollapsed
                    return (
                        <section key={key} data-testid={`column-${key}`}
                            onDragOver={canDrop ? e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (overKey !== key) setOverKey(key) } : undefined}
                            onDragLeave={canDrop ? e => {
                                // 移進子元素也會觸發 dragleave，只有真的離開這欄才取消
                                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOverKey(k => k === key ? null : k)
                            } : undefined}
                            onDrop={canDrop ? e => {
                                e.preventDefault()
                                const item = dragging
                                setDragging(null); setOverKey(null)
                                if (item && target !== undefined) onMove?.(item, target)
                            } : undefined}
                            style={{
                            outline: canDrop ? `2px ${isOver ? 'solid' : 'dashed'} ${config.color}` : 'none',
                            outlineOffset: -1,
                            background: isOver ? config.drop : T.bgSidebar,
                            ...(collapsed
                                ? { flex: `0 0 ${COLLAPSED_WIDTH}px`, width: COLLAPSED_WIDTH }
                                : { flex: `1 0 ${COLUMN_MIN_WIDTH}px`, minWidth: COLUMN_MIN_WIDTH }),
                            display: 'flex', flexDirection: 'column', minHeight: 0,
                            borderRadius: 10,
                            border: `1px solid ${T.borderLight}`,
                            borderTop: `3px solid ${config.color}`,
                        }}>
                            {collapsed ? (
                                <button
                                    onClick={() => setNoDueCollapsed(false)}
                                    title={`展開「${config.label}」（${items.length} 項）`}
                                    style={{
                                        flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8,
                                        padding: '10px 0', background: 'none', border: 'none', cursor: 'pointer',
                                        color: config.color, fontSize: 14, fontWeight: 600,
                                    }}
                                >
                                    <Icon name={config.icon} />
                                    <span style={{ writingMode: 'vertical-rl', letterSpacing: 2 }}>{config.label}</span>
                                    <span style={{ fontSize: 13, fontWeight: 400, color: T.textSecondary }}>{items.length}</span>
                                </button>
                            ) : (<>
                            <header style={{
                                padding: '10px 12px 8px', flexShrink: 0,
                                display: 'flex', alignItems: 'center', gap: 6,
                                fontSize: 14, fontWeight: 600, color: config.color,
                            }}>
                                <Icon name={config.icon} />{config.label}
                                <span style={{ fontSize: 13, fontWeight: 400, color: T.textSecondary }}>{items.length}</span>
                                {key === 'noduedate' && (
                                    <button
                                        onClick={() => setNoDueCollapsed(true)}
                                        title="收起"
                                        style={{
                                            marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 2,
                                            background: 'none', border: 'none', cursor: 'pointer',
                                            color: T.textSecondary, fontSize: 13, fontWeight: 400, padding: 2,
                                        }}
                                    >收起<Icon name="chevronRight" /></button>
                                )}
                            </header>
                            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 8px 8px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                                {items.length === 0 ? (
                                    <div style={{ fontSize: 13, color: T.textSecondary, textAlign: 'center', padding: '20px 0' }}>
                                        {query.trim() ? '沒有符合' : '沒有項目'}
                                    </div>
                                ) : items.map(item => (
                                    <TaskCard
                                        key={itemKey(item)}
                                        item={item} todayStr={todayStr} weekStr={weekStr}
                                        onJump={onJump} onFocus={onFocus} onPause={onPause}
                                        onDragStart={onMove ? setDragging : undefined}
                                        onDragEnd={() => { setDragging(null); setOverKey(null) }}
                                        isDragging={!!dragging && itemKey(dragging) === itemKey(item)}
                                    />
                                ))}
                            </div>
                            </>)}
                        </section>
                    )
                })}
            </div>
            {pausedItems.length > 0 && (
                <PausedDrawer
                    items={pausedItems} open={pausedOpen} onToggle={() => setPausedOpen(v => !v)}
                    onJump={onJump} onResume={onResume}
                />
            )}
            </div>
            </div>
        </FullscreenPanel>
    )
}
