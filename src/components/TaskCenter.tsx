// src/components/TaskCenter.tsx — 任務中心（全螢幕五欄看板）
//
// 原本是右側 360px 抽屜＋分頁；改成全螢幕後五個時間分組直接攤成五欄，分頁就不需要了。
// 「無截止日」是第五欄，預設收成窄條（項目多又不急），點開才展開、會記住；已完成預設藏起來。
import { useState, useEffect, useMemo, useRef, useLayoutEffect } from 'react'
import type { BoardRecord } from '../db'
import { getTodayStr, getWeekLaterStr, formatDueDate } from '../utils/date'
import { scanBoards, type TaskItem } from '../utils/todoScan'
import { GROUP_ORDER, getGroupKey, groupTasks, dropTargetDate, type GroupKey } from '../utils/taskCenterBoard'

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

// 五個分組是同一條時間軸上的刻度，圖示走同一族（Alarm→Calendar*→Inbox）。
const GROUP_CONFIG: Record<GroupKey, { icon: IconName; label: string; color: string; bg: string }> = {
    overdue:   { icon: 'dueOverdue', label: '已逾期',   color: '#ff4d4f', bg: '#fff5f5' },
    today:     { icon: 'dueToday',   label: '今天',     color: '#e67e00', bg: '#fff7f0' },
    week:      { icon: 'dueWeek',    label: '7 天內',   color: '#3b82f6', bg: '#eff6ff' },
    later:     { icon: 'dueLater',   label: '之後',     color: '#888',    bg: '#f5f5f5' },
    noduedate: { icon: 'dueNone',    label: '無截止日', color: '#aaa',    bg: '#fafafa' },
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
}

export function TaskCard({ item, todayStr, weekStr, onJump, onFocus, onPause, onDragStart, onDragEnd, isDragging }: TaskCardProps) {
    const config = GROUP_CONFIG[getGroupKey(item.dueDate || undefined, todayStr, weekStr)]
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
                    flexShrink: 0, marginTop: 2,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                    {item.checked && <span style={{ color: 'white', display: 'flex' }}><Icon name="check" /></span>}
                </div>
                {/* 最多兩行：欄窄，只放一行常看不出是哪一項。被截斷時下方有「展開」 */}
                <div ref={textRef} data-testid="task-text" style={{
                    flex: 1, minWidth: 0, fontSize: 13, lineHeight: 1.45,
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
                    <span style={{
                        fontSize: 10, fontWeight: 500,
                        color: config.color, background: config.bg,
                        borderRadius: 4, padding: '2px 6px', flexShrink: 0,
                        border: `1px solid ${config.color}22`, whiteSpace: 'nowrap',
                    }}>
                        {formatDueDate(item.dueDate, todayStr)}
                    </span>
                )}
            </div>
            <div style={{ fontSize: 11, color: T.textMuted, display: 'flex', gap: 6, alignItems: 'center', minWidth: 0 }}>
                <span
                    title={item.boardName}
                    style={{
                        minWidth: 0, flexShrink: 1,
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                        fontSize: 10, lineHeight: 1.5,
                        color: T.accent, background: T.accentBg,
                        border: `1px solid ${T.accentBorder}`,
                        borderRadius: 4, padding: '1px 6px',
                        display: 'inline-flex', alignItems: 'center', gap: 4,
                    }}
                ><Icon name="cardBoard" />{item.boardName}</span>
                {item.focusCount > 0 && (
                    <span title={`跑完 ${item.focusCount} 個番茄`} style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                        <Icon name="pomodoro" />{item.focusCount}
                    </span>
                )}
                <span style={{ flex: 1 }} />
                {(truncated || expanded) && (
                    <button
                        onClick={e => { e.stopPropagation(); setExpanded(v => !v) }}
                        style={{
                            fontSize: 11, color: T.textMuted, background: 'none',
                            border: 'none', padding: '2px 4px', cursor: 'pointer', flexShrink: 0,
                        }}
                    >{expanded ? '收起' : '展開'}</button>
                )}
                {onPause && !item.checked && (
                    <button
                        title="暫緩：先收起來，之後在週回顧「將來／也許」再看"
                        onClick={e => { e.stopPropagation(); onPause(item) }}
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: 3,
                            fontSize: 11, color: T.textSecondary, background: 'transparent',
                            border: `1px solid ${T.borderLight}`, borderRadius: 6,
                            padding: '2px 7px', cursor: 'pointer', flexShrink: 0,
                        }}
                    ><Icon name="pause" />暫緩</button>
                )}
                {onFocus && !item.checked && (
                    // 常駐：原本只在 hover 時出現，驗收發現要先捲動才叫得出來。
                    <button
                        title="綁這項開始專注"
                        onClick={e => { e.stopPropagation(); onFocus(item) }}
                        style={{
                            display: 'inline-flex', alignItems: 'center', gap: 3,
                            fontSize: 11, color: T.accent, background: T.accentBg,
                            border: `1px solid ${T.accentBorder}`, borderRadius: 6,
                            padding: '2px 7px', cursor: 'pointer', flexShrink: 0,
                        }}
                    ><Icon name="pomodoro" />專注</button>
                )}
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
                                style={{ flex: 1, minWidth: 0, fontSize: 13, color: T.textSecondary, cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                            >⏸ {item.todoText}</span>
                            <span style={{ fontSize: 11, color: T.textMuted, flexShrink: 0, maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.boardName}</span>
                            {onResume && (
                                <button
                                    onClick={() => onResume(item)}
                                    style={{
                                        display: 'inline-flex', alignItems: 'center', gap: 3, flexShrink: 0,
                                        fontSize: 12, color: T.accent, background: T.accentBg,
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

export function TaskCenter({ boards, onJump, onClose, onFocus, onMove, onPause, onResume }: TaskCenterProps) {
    const [query, setQuery] = useState('')
    const [showDone, setShowDone] = useState(false)
    const [dragging, setDragging] = useState<TaskItem | null>(null)
    const [overKey, setOverKey] = useState<GroupKey | null>(null)
    const [pausedOpen, setPausedOpen] = useState(false)
    const [noDueCollapsed, setNoDueCollapsedState] = useState(readNoDueCollapsed)
    const setNoDueCollapsed = (v: boolean) => {
        setNoDueCollapsedState(v)
        try { localStorage.setItem(NODUE_COLLAPSED_KEY, String(v)) } catch { /* empty */ }
    }

    const todayStr = getTodayStr()
    const weekStr = getWeekLaterStr()

    const allItems = useMemo(() => scanBoards(boards), [boards])
    const columns = useMemo(
        () => groupTasks(allItems, query, showDone, todayStr, weekStr),
        [allItems, query, showDone, todayStr, weekStr],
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
            badge={`待辦 ${totalActive} · 已完成 ${totalComplete}${overdueCount > 0 ? ` · ${overdueCount} 逾期` : ''}`}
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
            headerActions={(
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: T.textSecondary, cursor: 'pointer', userSelect: 'none', flexShrink: 0 }}>
                    <input type="checkbox" checked={showDone} onChange={e => setShowDone(e.target.checked)} />
                    顯示已完成
                </label>
            )}
        >
            <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
            <div style={{
                flex: 1, minHeight: 0, boxSizing: 'border-box',
                display: 'flex', gap: 12, padding: 16,
                overflowX: 'auto', overflowY: 'hidden',
            }}>
                {GROUP_ORDER.map(key => {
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
                            background: isOver ? config.bg : T.bgSidebar,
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
                                        color: config.color, fontSize: 13, fontWeight: 600,
                                    }}
                                >
                                    <Icon name={config.icon} />
                                    <span style={{ writingMode: 'vertical-rl', letterSpacing: 2 }}>{config.label}</span>
                                    <span style={{ fontSize: 11, fontWeight: 400, color: T.textMuted }}>{items.length}</span>
                                </button>
                            ) : (<>
                            <header style={{
                                padding: '10px 12px 8px', flexShrink: 0,
                                display: 'flex', alignItems: 'center', gap: 6,
                                fontSize: 13, fontWeight: 600, color: config.color,
                            }}>
                                <Icon name={config.icon} />{config.label}
                                <span style={{ fontSize: 11, fontWeight: 400, color: T.textMuted }}>{items.length}</span>
                                {key === 'noduedate' && (
                                    <button
                                        onClick={() => setNoDueCollapsed(true)}
                                        title="收起"
                                        style={{
                                            marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 2,
                                            background: 'none', border: 'none', cursor: 'pointer',
                                            color: T.textMuted, fontSize: 12, fontWeight: 400, padding: 2,
                                        }}
                                    >收起<Icon name="chevronRight" /></button>
                                )}
                            </header>
                            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 8px 8px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                                {items.length === 0 ? (
                                    <div style={{ fontSize: 12, color: T.textMuted, textAlign: 'center', padding: '20px 0' }}>
                                        {query ? '沒有符合的待辦' : '沒有待辦'}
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
        </FullscreenPanel>
    )
}
