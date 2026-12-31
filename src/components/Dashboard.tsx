import React, { useMemo } from 'react'
import type { BoardRecord } from '../db'
import { getCardShapes } from '../utils/snapshot'
import { inboxActiveCount, inboxActiveShapeIds } from '../utils/inboxModel'
import { boardHasLiveTasks } from '../utils/todoScan'
import { getTodayStr, formatRelativeDate, toDateStr, getISOWeekNumber } from '../utils/date'
import { stripHtml } from '../utils/stringUtils'
import { inboxLineText } from '../utils/inboxTriage'
import { EmptyState } from './ui/EmptyState'
import { T } from '../theme/tokens'
import { Icon } from './ui/icons'
import { TYPE_COLOR, CARD_TYPE_ICON } from '../utils/cardMeta'
import type { CardType } from './card-shape/type/CardShape'
import { isOverdue, isOpenDueToday } from '../utils/dueStatus'
import { isPausedTodo } from '../utils/todoPause'

interface DashboardProps {
    boards: BoardRecord[]
    onSwitch: (boardId: string) => void
    onOpenTaskCenter: () => void
    /** 開復盤中心並**落在日記分頁**——按鈕名稱「開啟今日日記」承諾了目的地就得兌現 */
    onOpenTodayJournal: () => void
    onOpenOverview: () => void
    onQuickCapture: () => void
    sidebarWidth: number
}

/**
 * 主頁版型（2026-11-26 使用者選 A 兩欄式）：原本單欄 800px，1920 寬螢幕上兩側各空 ~445px、
 * 底部空 ~290px。改成 1200px 兩欄——左欄「今日日記＋今日待辦」、右欄收件匣——底下最近白板一排。
 * 兩欄用 auto-fit：可用寬度不到 2×380px（視窗縮窄）就自動疊成單欄。
 */
const PAGE_MAX_WIDTH = 1200
const COLUMN_MIN_WIDTH = 380
/** 右欄收件匣列數：約等於左欄兩張卡疊起來的高度 */
const INBOX_PREVIEW_COUNT = 10
const RECENT_BOARD_COUNT = 5

function getWeekRange(): { start: string; end: string } {
    const today = new Date()
    const day = today.getDay()
    const daysFromMonday = day === 0 ? 6 : day - 1
    const monday = new Date(today)
    monday.setDate(today.getDate() - daysFromMonday)
    const sunday = new Date(monday)
    sunday.setDate(monday.getDate() + 6)
    return { start: toDateStr(monday), end: toDateStr(sunday) }
}

function getDateLabel(): string {
    const now = new Date()
    const m = now.getMonth() + 1
    const d = now.getDate()
    const weekDays = ['日', '一', '二', '三', '四', '五', '六']
    const weekDay = weekDays[now.getDay()]
    const weekNum = getISOWeekNumber(now)
    return `今天是 ${m} 月 ${d} 日（週${weekDay}） 第 ${weekNum} 週`
}


export function Dashboard({
    boards, onSwitch, onOpenTaskCenter, onOpenTodayJournal,
    onOpenOverview, onQuickCapture, sidebarWidth,
}: DashboardProps) {
    const todayStr = getTodayStr()
    const { start: weekStart, end: weekEnd } = useMemo(() => getWeekRange(), [])

    const inboxBoard = useMemo(() => boards.find(b => b.isInbox) ?? null, [boards])
    const journalBoard = useMemo(() => boards.find(b => b.isJournal) ?? null, [boards])

    const stats = useMemo(() => {
        // 不含延後中、已轉成任務的（收件匣新版，開發 5）
        const inboxCount = inboxBoard ? inboxActiveCount(inboxBoard.snapshot, todayStr) : 0
        let overdueCount = 0
        let todayCount = 0
        let weekDoneCount = 0
        for (const board of boards) {
            if (!boardHasLiveTasks(board)) continue
            for (const shape of getCardShapes(board.snapshot)) {
                if (shape.props.type !== 'todo') continue
                for (const t of shape.props.todos ?? []) {
                    if (isPausedTodo(t)) continue
                    if (isOverdue(t, todayStr)) overdueCount++
                    else if (isOpenDueToday(t, todayStr)) todayCount++
                    else if (t.checked && t.dueDate && t.dueDate >= weekStart && t.dueDate <= weekEnd) weekDoneCount++
                }
            }
        }
        return { inboxCount, overdueCount, todayCount, weekDoneCount }
    }, [boards, inboxBoard, todayStr, weekStart, weekEnd])

    const journalPreview = useMemo(() => {
        if (!journalBoard) return null
        const shapes = getCardShapes(journalBoard.snapshot)
        const todayCard = shapes.find(s => s.props.journalDate === todayStr)
        if (!todayCard) return null
        const text = stripHtml(todayCard.props.text ?? '')
        return text.length > 0 ? text.slice(0, 60) + (text.length > 60 ? '...' : '') : null
    }, [journalBoard, todayStr])

    const todayTodos = useMemo(() => {
        const items: Array<{
            boardId: string; boardName: string; shapeId: string
            text: string; isOverdue: boolean
        }> = []
        for (const board of boards) {
            if (board.isHome || board.isInbox || !boardHasLiveTasks(board)) continue
            for (const shape of getCardShapes(board.snapshot)) {
                if (shape.props.type !== 'todo') continue
                for (const t of shape.props.todos ?? []) {
                    if (isPausedTodo(t)) continue
                    const overdue = isOverdue(t, todayStr)
                    if (overdue || isOpenDueToday(t, todayStr)) {
                        items.push({ boardId: board.id, boardName: board.name, shapeId: shape.id, text: t.text, isOverdue: overdue })
                    }
                }
            }
        }
        items.sort((a, b) => (a.isOverdue === b.isOverdue ? 0 : a.isOverdue ? -1 : 1))
        return items
    }, [boards, todayStr])

    const recentBoards = useMemo(() =>
        boards
            .filter(b => !b.isHome && !b.isInbox && !b.isJournal && b.lastVisitedAt)
            .sort((a, b) => (b.lastVisitedAt ?? 0) - (a.lastVisitedAt ?? 0))
            .slice(0, RECENT_BOARD_COUNT),
        [boards]
    )

    // 跟收件匣清單同一個順序，不含延後中的
    const inboxPreviews = useMemo(() => {
        if (!inboxBoard) return []
        const byId = new Map(getCardShapes(inboxBoard.snapshot).map(s => [s.id, s]))
        return inboxActiveShapeIds(inboxBoard.snapshot, todayStr)
            .slice(0, INBOX_PREVIEW_COUNT)
            .flatMap(id => byId.get(id) ?? [])
    }, [inboxBoard, todayStr])

    const bg = T.bgApp
    const cardBg = T.bgPanel
    const cardBgHover = T.bgHover
    const border = T.borderLight
    const textPrimary = T.textPrimary
    const textSecondary = T.textSecondary
    // 主頁的輔助字原用 --text-muted（#64748b），在卡片底色上對比只有 3.07:1，未達 WCAG AA 4.5:1。
    // 2026-11-26 使用者同意：主頁一律改用 --text-secondary（#94a3b8，5.71:1），字級 11/12 → 13px。
    const textMuted = T.textSecondary
    const accentColor = T.accent

    const sectionLabel: React.CSSProperties = {
        fontSize: 13, fontWeight: 700, color: textMuted,
        textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 14,
    }

    // 區塊右上的導覽連結。原本是 accent 藍字＋「→」，同一個畫面出現四次＝
    // 四個同樣搶眼的東西在競爭注意力，但它們都只是「去別的地方」。
    // 改成預設次級灰、hover 才轉 accent；箭頭是裝飾，拿掉。
    const linkBtn: React.CSSProperties = {
        fontSize: 13, color: textMuted, background: 'transparent',
        border: 'none', cursor: 'pointer', fontWeight: 500, padding: 0,
        transition: 'color 0.12s',
    }
    const linkHover = {
        onMouseEnter: (e: React.MouseEvent<HTMLButtonElement>) => { e.currentTarget.style.color = accentColor },
        onMouseLeave: (e: React.MouseEvent<HTMLButtonElement>) => { e.currentTarget.style.color = textMuted },
    }

    const actionBtn: React.CSSProperties = {
        marginTop: 14, padding: '7px 14px', borderRadius: 7,
        border: `1px solid ${border}`, background: 'transparent',
        color: textSecondary, cursor: 'pointer', fontSize: 13, fontWeight: 500,
        transition: 'color 0.12s, border-color 0.12s',
    }
    const actionHover = {
        onMouseEnter: (e: React.MouseEvent<HTMLButtonElement>) => {
            e.currentTarget.style.color = accentColor
            e.currentTarget.style.borderColor = accentColor
        },
        onMouseLeave: (e: React.MouseEvent<HTMLButtonElement>) => {
            e.currentTarget.style.color = textSecondary
            e.currentTarget.style.borderColor = border
        },
    }

    // 區塊外框。「最近使用白板」與「收件匣預覽」原本也是卡片，於是整個儀表板
    // 從上到下八個圓角白盒——什麼都是卡片就等於什麼都不是重點。
    // 它們其實只是頁面上的段落，拿掉外框後只靠 sectionLabel 分段。
    const plainSection: React.CSSProperties = { marginBottom: 28 }
    const panelCard: React.CSSProperties = {
        background: cardBg, border: `1px solid ${border}`, borderRadius: 12, padding: 20,
    }
    // 左欄兩張卡平分右欄收件匣的高度；按鈕推到卡底，兩張卡的按鈕位置才一致
    const stackCard: React.CSSProperties = { ...panelCard, flex: 1, display: 'flex', flexDirection: 'column' }
    const bottomBtn: React.CSSProperties = { ...actionBtn, marginTop: 'auto', alignSelf: 'flex-start' }

    /**
     * 狀態列。原本是四格 KPI 卡（28px 粗體數字），但實測四格常年有三格是 0——
     * 用一整格的視覺重量宣告「沒有逾期任務」是在演儀表板，不是在給資訊。
     * 改成一行、**只列不為 0 的**；全部為 0 時就直說今天沒事。
     */
    // 「待整理」數已移到右欄收件匣的標題，這裡不再重複
    const statItems = ([
        { key: 'overdue', label: '逾期', value: stats.overdueCount, color: T.dueOverdue, onClick: onOpenTaskCenter },
        { key: 'today', label: '今日到期', value: stats.todayCount, color: T.dueToday, onClick: onOpenTaskCenter },
        { key: 'weekDone', label: '本週完成', value: stats.weekDoneCount, color: '#22c55e', onClick: onOpenTaskCenter },
    ] as const).filter(s => s.value > 0)

    return (
        <div style={{
            position: 'fixed', top: 0, left: 0, right: sidebarWidth, bottom: 0,
            overflow: 'auto', background: bg,
            transition: 'right 0.2s cubic-bezier(0.4,0,0.2,1)',
            fontFamily: 'inherit',
        }}>
            <div style={{ maxWidth: PAGE_MAX_WIDTH, margin: '0 auto', padding: '32px 24px', color: textPrimary }}>

                {/* ── Header ──
                    原本第一行是「早安／午安／晚安」。那是最典型的「助理在跟你打招呼」，
                    佔了整個畫面最大的字級卻不帶任何資訊；真正有用的是它下面那行日期。
                    直接把日期升上來當標題。 */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
                    <div style={{ fontSize: 17, fontWeight: 600 }}>{getDateLabel()}</div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
                        <button
                            onClick={onQuickCapture}
                            style={{
                                padding: '7px 14px', borderRadius: 8, border: `1px solid ${border}`,
                                background: cardBg, color: textSecondary, cursor: 'pointer',
                                fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap',
                            }}
                        >
                            Ctrl+Space 快速新增 →
                        </button>
                    </div>
                </div>

                {/* ── 狀態列（原四格 KPI，見上方 statItems 的說明）。全為 0 就整行不顯示：
                    收件匣數在右欄標題，這裡再寫「沒有待處理的事」會跟它矛盾 ── */}
                {statItems.length > 0 && <div style={{
                    display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '6px 20px',
                    marginBottom: 20, fontSize: 13,
                }}>
                    {statItems.map(s => (
                        <button
                            key={s.key}
                            onClick={s.onClick}
                            style={{
                                display: 'inline-flex', alignItems: 'baseline', gap: 5,
                                background: 'transparent', border: 'none', padding: 0,
                                cursor: 'pointer', fontSize: 13,
                                fontFamily: 'inherit',
                            }}
                        >
                            <span style={{ fontSize: 15, fontWeight: 700, color: s.color }}>{s.value}</span>
                            <span style={{ color: textMuted }}>{s.label}</span>
                        </button>
                    ))}
                </div>}

                {/* ── 兩欄：左「今日日記＋今日待辦」、右收件匣 ── */}
                {/* minmax(0, 1fr) 不可改回 1fr：1fr 的下限是內容寬，右欄一條不換行的長待辦就會把它撐寬，
                    左欄「今日日記」被擠成一條細縫、字變直排（2026-09-30 實測；與 58cd34a 月曆格線同一個坑） */}
                <div style={{
                    display: 'grid', gap: 16, marginBottom: 28,
                    gridTemplateColumns: `repeat(auto-fit, minmax(min(${COLUMN_MIN_WIDTH}px, 100%), 1fr))`,
                }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
                    <div style={stackCard}>
                        <div style={sectionLabel}>今日日記</div>
                        <div style={{ fontSize: 14, color: textSecondary, lineHeight: 1.7, minHeight: 64, marginBottom: 14 }}>
                            {journalPreview
                                ? journalPreview
                                : <EmptyState compact title="今天還沒寫日記" hint="記一句今天發生的事，或回顧昨天。" />
                            }
                        </div>
                        <button style={bottomBtn} {...actionHover} onClick={onOpenTodayJournal}>開啟今日日記</button>
                    </div>

                    <div style={stackCard}>
                        <div style={sectionLabel}>今日待辦</div>
                        {todayTodos.length === 0 ? (
                            <div style={{ minHeight: 64, marginBottom: 14 }}>
                                <EmptyState
                                    compact
                                    title="今日沒有待辦"
                                    hint="在待辦卡片上設到期日，當天就會出現在這裡。"
                                />
                            </div>
                        ) : (
                            <div style={{ minHeight: 64, marginBottom: 14 }}>
                                {todayTodos.slice(0, 5).map((item, i) => (
                                    <div
                                        key={i}
                                        onClick={() => onSwitch(item.boardId)}
                                        style={{
                                            display: 'flex', alignItems: 'center', gap: 8,
                                            padding: '6px 0', cursor: 'pointer',
                                            borderBottom: i < Math.min(todayTodos.length, 5) - 1
                                                ? `1px solid ${border}` : 'none',
                                        }}
                                    >
                                        <div style={{
                                            width: 14, height: 14, borderRadius: 3, flexShrink: 0,
                                            border: `1.5px solid ${item.isOverdue ? T.dueOverdue : T.dueToday}`,
                                        }} />
                                        <span style={{
                                            flex: 1, fontSize: 13, color: textPrimary,
                                            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                                        }}>
                                            {item.text}
                                        </span>
                                        <span style={{
                                            fontSize: 13, padding: '2px 6px', borderRadius: 4, flexShrink: 0,
                                            background: item.isOverdue
                                                ? T.dueOverdueTagBg
                                                : T.dueTodayTagBg,
                                            color: item.isOverdue ? T.dueOverdueTagText : T.dueTodayTagText,
                                        }}>
                                            {item.isOverdue ? '逾期' : '今天'}
                                        </span>
                                    </div>
                                ))}
                                {todayTodos.length > 5 && (
                                    <div style={{ fontSize: 13, color: textMuted, paddingTop: 8 }}>
                                        還有 {todayTodos.length - 5} 筆...
                                    </div>
                                )}
                            </div>
                        )}
                        <button style={bottomBtn} {...actionHover} onClick={onOpenTaskCenter}>查看全部</button>
                    </div>
                  </div>

                    {/* ── 收件匣（原本在頁面最下方，是全頁最重的元素：每列有底色＋外框＋白字。
                        放進卡片後列與列只用細線分隔，跟今日待辦的清單同一種樣子）── */}
                    <div style={{ ...panelCard, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 14 }}>
                            <div style={{ ...sectionLabel, marginBottom: 0 }}>
                                收件匣{stats.inboxCount > 0 && ` · ${stats.inboxCount} 張待整理`}
                            </div>
                            {inboxBoard && (
                                <button style={linkBtn} {...linkHover} onClick={() => onSwitch(inboxBoard.id)}>開啟收件匣</button>
                            )}
                        </div>
                        {inboxPreviews.length === 0 ? (
                            <EmptyState compact title="收件匣是空的" hint="按 Ctrl+Space 隨手記一筆，之後再整理。" />
                        ) : (
                            <div style={{ display: 'flex', flexDirection: 'column' }}>
                                {inboxPreviews.map((shape, i) => (
                                    <div key={shape.id} style={{
                                        display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0',
                                        borderBottom: i < inboxPreviews.length - 1 ? `1px solid ${border}` : 'none',
                                    }}>
                                        <span style={{ display: 'flex', color: TYPE_COLOR[(shape.props.type ?? 'text') as CardType] ?? textMuted }}>
                                            <Icon name={CARD_TYPE_ICON[(shape.props.type ?? 'text') as CardType] ?? 'cardText'} size="md" />
                                        </span>
                                        <span style={{
                                            flex: 1, fontSize: 13, color: textPrimary,
                                            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                                        }}>
                                            {inboxLineText(shape.props).slice(0, 80)}
                                        </span>
                                    </div>
                                ))}
                                {stats.inboxCount > inboxPreviews.length && (
                                    <div style={{ fontSize: 13, color: textMuted, paddingTop: 8 }}>
                                        還有 {stats.inboxCount - inboxPreviews.length} 張…
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>

                {/* ── Recent Boards ── */}
                <div style={plainSection}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                        <div style={{ ...sectionLabel, marginBottom: 0 }}>最近使用白板</div>
                        <button style={linkBtn} {...linkHover} onClick={onOpenOverview}>白板總覽</button>
                    </div>
                    {recentBoards.length === 0 ? (
                        <EmptyState
                            compact
                            title="還沒有最近開過的白板"
                            hint="白板總覽可以新增白板，或從模板建一塊。"
                            actionLabel="白板總覽"
                            onAction={onOpenOverview}
                        />
                    ) : (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
                            {recentBoards.map(board => (
                                <div
                                    key={board.id}
                                    onClick={() => onSwitch(board.id)}
                                    style={{ cursor: 'pointer', borderRadius: 10, border: `1px solid ${border}`, overflow: 'hidden' }}
                                >
                                    <div style={{
                                        height: 150, background: cardBgHover, overflow: 'hidden',
                                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                                    }}>
                                        {board.thumbnail
                                            ? <img src={board.thumbnail} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                            : <span style={{ color: textMuted, opacity: 0.5 }}><Icon name="overview" size="md" /></span>
                                        }
                                    </div>
                                    <div style={{ padding: '8px 10px' }}>
                                        <div style={{ fontSize: 13, fontWeight: 600, color: textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                            {board.name}
                                        </div>
                                        <div style={{ fontSize: 13, color: textMuted, marginTop: 2 }}>
                                            {formatRelativeDate(board.lastVisitedAt ?? board.updatedAt)}
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* ux-audit A5(a)：底部原有「卡片庫／復盤中心／知識圖譜」三張大捷徑卡，
                    與右側欄同名項目完全重複（側欄恆在，不需要第二個入口）→ 已移除。 */}

            </div>
        </div>
    )
}
