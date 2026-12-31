// src/components/inbox/InboxView.tsx
//
// 收件匣新版（開發 5 第一期，2026-12-26 規格卡）：左清單、右詳情，取代收件匣白板畫面與全螢幕整理模式。
//
// 背後還是收件匣白板的 tldraw editor（見 InboxBoard），只是不畫出來：
// 卡片的讀取、修改都走這個 editor，存檔照舊由自動存檔負責，所以同步、備份、MCP、手機都不用改。
// 「移到白板」「從垃圾桶還原」走 App 既有的 handler（會發事件回來改這個 editor）。
//
// 純邏輯（分組、篩選、延後日期、空卡判斷、復原檢查）在 utils/inboxModel.ts。

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Editor, TLShapeId } from 'tldraw'
import { useValue } from 'tldraw'
import type { BoardRecord } from '../../db'
import type { TLCardShape, CardType } from '../card-shape/type/CardShape'
import {
    buildInboxViewFromRecords, snoozeDate, splitBracketPrefix, clipTitle, htmlLines, isBlankNewCard, propsFingerprint, checkMovedCard, classifyPaste, addDays,
    KEEP_REMIND_AT, KEEP_WARN_AT,
    type InboxFilter, type InboxItem, type SnoozeOption,
} from '../../utils/inboxModel'
import { addInboxLog, loadInboxLog, removeInboxLog, type InboxLogEntry } from '../../utils/inboxLog'
import { textCardToTodoPatch } from '../../utils/inboxTriage'
import { getSnapshotStore, sanitizeCardProps, type SnapshotShapeProps } from '../../utils/snapshot'
import { saveCardToTrash, getCardPreview } from '../../utils/trashUtils'
import { getTodayStr } from '../../utils/date'
import { showToast } from '../../utils/toast'
import { canPickInboxFiles } from '../../platform/fileStore'
import { CARD_TYPE_ICON, TYPE_LABEL, TYPE_COLOR, hexToRgba } from '../../utils/cardMeta'
import { Icon } from '../ui/icons'
import { MoveCardModal } from '../MoveCardModal'
import { InboxDetailBody } from './InboxDetailBody'
import {
    createTextCard, createTodoCard, createEmptyLinkCard, createTableCard, createColorCard,
    createLinkCardFromUrl, createTextCardFromPlain, createImageCardFromDataUrl,
    addPickedFiles, addImageFiles, addDroppedFiles, type AddResult, type NewCardKind,
} from './inboxCreate'
import { readAsDataUrl } from '../../utils/compressImage'
import { T } from '../../theme/tokens'
import { useIsDark } from '../../theme/ThemeContext'

export interface InboxViewProps {
    editor: Editor
    boards: BoardRecord[]
    inboxBoardId: string
    inboxBoardName: string
    /** App 的 handleMoveCardsToBoard；live＝editor 裡最新的那份 shape */
    onMoveCards: (shapeIds: string[], targetBoardId: string, sourceBoardId?: string, live?: Record<string, unknown>) => number
    onRestoreTrashedCard: (shapeId: string, boardId: string | null) => Promise<{ boardId: string; boardName: string } | string>
    onCardTrashed?: () => void
    recentlyTrashedShapeIds: React.MutableRefObject<Set<string>>
    jumpRef: React.MutableRefObject<((shapeId: string, x: number, y: number) => void) | null>
}

type Rec = Parameters<typeof buildInboxViewFromRecords>[0][number]

/** 收件匣用中文類型名（共用的 TYPE_LABEL 有幾個是英文，別處在用不改它；色票跟「＋ 新增」選單同名） */
const INBOX_TYPE_LABEL: Partial<Record<CardType, string>> = { todo: '待辦', journal: '日誌', color: '色票' }
const typeLabel = (t: string) => INBOX_TYPE_LABEL[t as CardType] ?? TYPE_LABEL[t as CardType] ?? t

const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六']
function dateLabel(dateStr: string): string {
    const d = new Date(`${dateStr}T00:00:00Z`)
    return `${d.getUTCMonth() + 1}/${d.getUTCDate()}（${WEEKDAY[d.getUTCDay()]}）`
}
function timeLabel(ms: number | null, todayStr: string): string {
    if (ms === null) return ''
    const d = new Date(ms)
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    return day === todayStr ? hm : `${d.getMonth() + 1}/${d.getDate()}`
}

/** 焦點在輸入框、文字編輯器裡：快捷鍵和貼上都讓給它 */
function isTypingTarget(t: EventTarget | null): boolean {
    const el = t as HTMLElement | null
    if (!el || !el.tagName) return false
    return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
}

const SNOOZE_OPTIONS: { key: SnoozeOption; label: string }[] = [
    { key: 'tomorrow', label: '明天' },
    { key: 'nextMonday', label: '下週一' },
    { key: 'saturday', label: '週六' },
]

const ADD_MENU: { kind: NewCardKind; label: string }[] = [
    { kind: 'text', label: '文字' }, { kind: 'image', label: '圖片' }, { kind: 'link', label: '連結' },
    { kind: 'todo', label: '待辦' }, { kind: 'table', label: '表格' }, { kind: 'color', label: '色票' },
]

export function InboxView({ editor, boards, inboxBoardId, inboxBoardName, onMoveCards, onRestoreTrashedCard, onCardTrashed, recentlyTrashedShapeIds, jumpRef }: InboxViewProps) {
    const isDark = useIsDark()
    const rootRef = useRef<HTMLDivElement>(null)
    const detailRef = useRef<HTMLDivElement>(null)
    const imageInputRef = useRef<HTMLInputElement>(null)

    const [filter, setFilter] = useState<InboxFilter>('all')
    const [selectedId, setSelectedId] = useState<string | null>(null)
    const [processedOpen, setProcessedOpen] = useState(false)
    const [log, setLog] = useState<InboxLogEntry[]>([])
    const [moving, setMoving] = useState(false)
    const [snoozeOpen, setSnoozeOpen] = useState(false)
    const [addOpen, setAddOpen] = useState(false)
    const [dragDepth, setDragDepth] = useState(0)
    const [windowW, setWindowW] = useState(() => window.innerWidth)
    /** 這次新增、還沒填內容的卡：離開時如果還是空的就不留下來 */
    const newIdsRef = useRef<Set<string>>(new Set())
    const todayStr = getTodayStr()

    const shapes = useValue('inbox-shapes', () => editor.getCurrentPageShapes(), [editor])
    const view = useMemo(() => buildInboxViewFromRecords(shapes as unknown as Rec[], todayStr, filter), [shapes, todayStr, filter])
    const allItems = useMemo(() => buildInboxViewFromRecords(shapes as unknown as Rec[], todayStr, 'all').items, [shapes, todayStr])
    const allCount = allItems.length
    // 篩選鈕上的張數（不含延後中、已處理）
    const filterCounts = useMemo(() => {
        const claude = allItems.filter(i => i.source === 'claude').length
        return { all: allItems.length, me: allItems.length - claude, claude }
    }, [allItems])
    const items = view.items

    const refreshLog = useCallback(() => { void loadInboxLog().then(setLog).catch(() => setLog([])) }, [])
    useEffect(() => { refreshLog() }, [refreshLog])

    useEffect(() => {
        const onResize = () => setWindowW(window.innerWidth)
        window.addEventListener('resize', onResize)
        return () => window.removeEventListener('resize', onResize)
    }, [])

    // 選中的卡不在清單裡（處理掉、被篩掉）→ 選清單第一張；新卡例外（剛建、清單可能還沒算到）
    useEffect(() => {
        if (selectedId && (items.some(i => i.shapeId === selectedId) || newIdsRef.current.has(selectedId))) return
        setSelectedId(items[0]?.shapeId ?? null)
    }, [items, selectedId])

    // 離開一張「新增後完全沒填」的卡：刪掉（不進垃圾桶，本來就是空的）
    const prevSelectedRef = useRef<string | null>(null)
    useEffect(() => {
        const prev = prevSelectedRef.current
        prevSelectedRef.current = selectedId
        if (!prev || prev === selectedId || !newIdsRef.current.has(prev)) return
        const shape = editor.getShape(prev as TLShapeId) as TLCardShape | undefined
        if (shape && isBlankNewCard(shape.props as unknown as Record<string, unknown>)) editor.deleteShapes([shape.id])
        newIdsRef.current.delete(prev)
    }, [selectedId, editor])
    // 離開收件匣時也一樣
    useEffect(() => () => {
        for (const id of newIdsRef.current) {
            const shape = editor.getShape(id as TLShapeId) as TLCardShape | undefined
            if (shape && isBlankNewCard(shape.props as unknown as Record<string, unknown>)) editor.deleteShapes([shape.id])
        }
    }, [editor])

    const selectedItem: InboxItem | null = items.find(i => i.shapeId === selectedId) ?? null
    const selectedShape = useValue('inbox-selected', () => (selectedId ? editor.getShape(selectedId as TLShapeId) as TLCardShape | undefined : undefined) ?? null, [editor, selectedId])

    /** 處理完一張：跳下一張（沒有下一張就上一張） */
    const goNextAfter = useCallback((id: string) => {
        const idx = items.findIndex(i => i.shapeId === id)
        const next = items[idx + 1] ?? items[idx - 1] ?? null
        setSelectedId(next?.shapeId ?? null)
        newIdsRef.current.delete(id)
    }, [items])

    // 搜尋結果、[[連結]] 跳到收件匣的卡：選中它
    useEffect(() => {
        jumpRef.current = (shapeId: string) => {
            if (!editor.getShape(shapeId as TLShapeId)) return
            setFilter('all')
            setSelectedId(shapeId)
        }
        return () => { jumpRef.current = null }
    }, [editor, jumpRef])

    // ── 新增 ─────────────────────────────────────────────────────────────
    const selectNew = useCallback((result: AddResult) => {
        for (const f of result.failures) showToast(`「${f.name}」沒有加入：${f.reason}`, 'error')
        if (result.ids.length === 0) return
        for (const id of result.ids) newIdsRef.current.add(id)
        setFilter(f => (f === 'claude' ? 'all' : f))
        setSelectedId(result.ids[0])
    }, [])

    const addCard = useCallback((kind: NewCardKind) => {
        setAddOpen(false)
        if (kind === 'image') { imageInputRef.current?.click(); return }
        const id = kind === 'text' ? createTextCard(editor)
            : kind === 'todo' ? createTodoCard(editor)
            : kind === 'link' ? createEmptyLinkCard(editor)
            : kind === 'table' ? createTableCard(editor)
            : createColorCard(editor)
        selectNew({ ids: [id], failures: [] })
    }, [editor, selectNew])

    const uploadFiles = useCallback(async () => {
        setAddOpen(false)
        selectNew(await addPickedFiles(editor))
    }, [editor, selectNew])

    // ── 動作 ─────────────────────────────────────────────────────────────
    const doMove = useCallback((targetBoardId: string) => {
        setMoving(false)
        const shape = selectedShape
        if (!shape || !selectedItem) return
        const target = boards.find(b => b.id === targetBoardId)
        const n = onMoveCards([shape.id], targetBoardId, inboxBoardId, { [shape.id]: structuredClone(shape) })
        if (n !== 1) { showToast('移到白板失敗（白板可能剛被刪掉）', 'error'); return }
        goNextAfter(shape.id)
        void addInboxLog({
            shapeId: shape.id, action: 'moved', at: Date.now(), title: selectedItem.title, type: selectedItem.type,
            targetBoardId, targetBoardName: target?.name ?? '', fingerprint: propsFingerprint(shape.props as unknown as Record<string, unknown>),
        }).then(refreshLog)
        showToast(`已移到「${target?.name ?? '白板'}」的暫存區`)
    }, [selectedShape, selectedItem, boards, onMoveCards, inboxBoardId, goNextAfter, refreshLog])

    const canTask = selectedShape?.props.type === 'text' || selectedShape?.props.type === 'link'
    const doTask = useCallback(() => {
        const shape = selectedShape
        if (!shape || !selectedItem || !canTask) return
        const props = shape.props as unknown as Record<string, unknown>
        let patch: Partial<SnapshotShapeProps> | null
        if (props.type === 'link') {
            const url = String(props.url ?? '')
            const title = String(props.title ?? '')
            patch = { type: 'todo', text: title, todos: [{ id: Math.random().toString(36).slice(2, 8), text: url || title, checked: false, dueDate: null }], h: 120 } as Partial<SnapshotShapeProps>
        } else {
            patch = textCardToTodoPatch(props)
        }
        if (!patch) return
        const before = structuredClone(props)
        editor.updateShape({ id: shape.id, type: 'card', props: patch as Partial<TLCardShape['props']>, meta: { inboxDoneAt: Date.now() } })
        goNextAfter(shape.id)
        void addInboxLog({ shapeId: shape.id, action: 'task', at: Date.now(), title: selectedItem.title, type: selectedItem.type, propsBefore: before }).then(refreshLog)
        showToast('已轉成任務，任務中心看得到')
    }, [selectedShape, selectedItem, canTask, editor, goNextAfter, refreshLog])

    const doSnooze = useCallback((date: string) => {
        setSnoozeOpen(false)
        const shape = selectedShape
        if (!shape) return
        editor.updateShape({ id: shape.id, type: 'card', meta: { inboxSnoozeUntil: date } })
        goNextAfter(shape.id)
        showToast(`延後到 ${dateLabel(date)}`)
    }, [selectedShape, editor, goNextAfter])

    const doKeep = useCallback(() => {
        const shape = selectedShape
        if (!shape || !selectedItem) return
        // 延後到期的卡按保留：保留下來，不再算「延後到期」
        editor.updateShape({ id: shape.id, type: 'card', meta: { inboxKeepCount: selectedItem.keepCount + 1, ...(selectedItem.snoozeUntil ? { inboxSnoozeUntil: null } : {}) } })
        goNextAfter(shape.id)
    }, [selectedShape, selectedItem, editor, goNextAfter])

    const doDelete = useCallback(() => {
        const shape = selectedShape
        if (!shape || !selectedItem) return
        recentlyTrashedShapeIds.current.add(shape.id)
        const sanitized = { ...shape, props: sanitizeCardProps(shape.props as unknown as SnapshotShapeProps) }
        void saveCardToTrash(shape.id, sanitized, inboxBoardId, inboxBoardName, shape.props.type, getCardPreview(shape as unknown as { props: Record<string, unknown> }))
            .then(() => onCardTrashed?.())
        goNextAfter(shape.id)
        editor.deleteShapes([shape.id])
        void addInboxLog({ shapeId: shape.id, action: 'deleted', at: Date.now(), title: selectedItem.title, type: selectedItem.type }).then(refreshLog)
    }, [selectedShape, selectedItem, recentlyTrashedShapeIds, inboxBoardId, inboxBoardName, onCardTrashed, editor, goNextAfter, refreshLog])

    // ── 已處理：復原、拿回來 ─────────────────────────────────────────────
    const undoEntry = useCallback(async (entry: InboxLogEntry) => {
        if (entry.action === 'moved') {
            const target = boards.find(b => b.id === entry.targetBoardId && !b.deletedAt)
            const current = target?.snapshot ? getSnapshotStore(target.snapshot)[entry.shapeId] : undefined
            const check = checkMovedCard(current as Rec | undefined, entry.fingerprint ?? '')
            const where = `「${entry.targetBoardName || '目標白板'}」`
            if (check === 'missing') { showToast(`這張卡已經不在${where}了（可能被刪掉或又搬走），沒辦法復原`, 'error'); return }
            if (check !== 'ok') {
                const why = check === 'placed' ? '已經從暫存區放上白板' : '移過去之後內容被改過'
                if (!window.confirm(`這張卡在${where}${why}。\n\n要把它（連同現在的內容）拿回收件匣嗎？`)) return
            }
            const n = onMoveCards([entry.shapeId], inboxBoardId, entry.targetBoardId)
            if (n !== 1) { showToast('復原失敗', 'error'); return }
        } else if (entry.action === 'task') {
            const shape = editor.getShape(entry.shapeId as TLShapeId)
            if (!shape) { showToast('這張卡已經不在收件匣了，沒辦法復原', 'error'); return }
            editor.updateShape({ id: shape.id, type: 'card', props: (entry.propsBefore ?? {}) as Partial<TLCardShape['props']>, meta: { inboxDoneAt: null } })
        } else {
            const res = await onRestoreTrashedCard(entry.shapeId, inboxBoardId)
            if (typeof res === 'string') { showToast(res, 'error'); return }
        }
        await removeInboxLog(entry.id)
        refreshLog()
        setFilter('all')
        setSelectedId(entry.shapeId)
    }, [boards, onMoveCards, inboxBoardId, editor, onRestoreTrashedCard, refreshLog])

    const unsnooze = useCallback((id: string) => {
        editor.updateShape({ id: id as TLShapeId, type: 'card', meta: { inboxSnoozeUntil: null } })
        setFilter('all')
        setSelectedId(id)
    }, [editor])

    // ── 鍵盤 ─────────────────────────────────────────────────────────────
    const keyRef = useRef<(e: KeyboardEvent) => void>(() => {})
    keyRef.current = (e: KeyboardEvent) => {
        const root = rootRef.current
        if (!root) return
        // 只處理收件匣裡（或沒有焦點＝body、window）的按鍵；別的面板開著、焦點在它裡面就不管
        const t = e.target
        const inside = t === window || t === document.body || (t instanceof Node && root.contains(t))
        if (!inside) return
        // 在文字編輯器裡按 Esc：離開編輯，焦點回清單，快捷鍵才按得到
        if (e.key === 'Escape' && isTypingTarget(e.target)) {
            if (document.querySelector('[data-editor-menu]')) return
            ;(e.target as HTMLElement).blur()
            root.focus()
            return
        }
        if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return
        if (moving || snoozeOpen || addOpen) {
            if (e.key === 'Escape') { setSnoozeOpen(false); setAddOpen(false) }
            return
        }
        const k = e.key.toLowerCase()
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            const idx = items.findIndex(i => i.shapeId === selectedId)
            const next = items[e.key === 'ArrowDown' ? idx + 1 : idx - 1]
            if (next) setSelectedId(next.shapeId)
            return
        }
        if (!selectedShape) return
        if (k === 'm') { e.preventDefault(); setMoving(true) }
        else if (k === 't' && canTask) { e.preventDefault(); doTask() }
        else if (k === 'l') { e.preventDefault(); setSnoozeOpen(o => !o) }
        else if (k === 'k') { e.preventDefault(); doKeep() }
        else if (k === 'd') { e.preventDefault(); doDelete() }
    }
    useEffect(() => {
        const h = (e: KeyboardEvent) => keyRef.current(e)
        window.addEventListener('keydown', h)
        return () => window.removeEventListener('keydown', h)
    }, [])

    // ── 貼上 ─────────────────────────────────────────────────────────────
    useEffect(() => {
        const onPaste = async (e: ClipboardEvent) => {
            const root = rootRef.current
            const t = e.target
            if (!root || isTypingTarget(t)) return
            if (!(t === document.body || (t instanceof Node && root.contains(t)))) return
            const data = e.clipboardData
            if (!data) return
            const imageItem = Array.from(data.items).find(i => i.type.startsWith('image/'))
            const text = data.getData('text/plain')
            const kind = classifyPaste(!!imageItem, text)
            if (kind === 'none') return
            e.preventDefault()
            e.stopPropagation()
            try {
                if (kind === 'image') {
                    const file = imageItem!.getAsFile()
                    if (!file) return
                    selectNew({ ids: [await createImageCardFromDataUrl(editor, await readAsDataUrl(file))], failures: [] })
                } else if (kind === 'url') {
                    const url = text.trim()
                    selectNew({ ids: [createLinkCardFromUrl(editor, url.startsWith('http') ? url : `https://${url}`)], failures: [] })
                } else {
                    selectNew({ ids: [createTextCardFromPlain(editor, text)], failures: [] })
                }
            } catch (err) {
                showToast(`貼上失敗：${String((err as Error)?.message ?? err)}`, 'error')
            }
        }
        document.addEventListener('paste', onPaste, true)
        return () => document.removeEventListener('paste', onPaste, true)
    }, [editor, selectNew])

    // ── 拖進來 ───────────────────────────────────────────────────────────
    const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files')
    const onDragEnter = (e: React.DragEvent) => { if (hasFiles(e)) { e.preventDefault(); setDragDepth(d => d + 1) } }
    const onDragOver = (e: React.DragEvent) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }
    const onDragLeave = (e: React.DragEvent) => { if (hasFiles(e)) setDragDepth(d => Math.max(0, d - 1)) }
    const onDrop = async (e: React.DragEvent) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        e.stopPropagation()
        setDragDepth(0)
        const files = Array.from(e.dataTransfer.files)
        if (files.length) selectNew(await addDroppedFiles(editor, files))
    }

    // ── 版面 ─────────────────────────────────────────────────────────────
    const listW = windowW <= 1100 ? 330 : 390
    const groups: { key: string; label: string | null; list: InboxItem[] }[] = []
    const due = items.filter(i => i.group === 'due')
    const today = items.filter(i => i.group === 'today')
    const earlier = items.filter(i => i.group === 'earlier')
    if (due.length) groups.push({ key: 'due', label: null, list: due })
    if (today.length) groups.push({ key: 'today', label: '今天', list: today })
    if (earlier.length) groups.push({ key: 'earlier', label: '較早', list: earlier })
    const processedCount = log.length + view.snoozed.length
    const isNewSelected = !!selectedId && newIdsRef.current.has(selectedId)
    // 詳情大標題：文字卡＝第一個有字的段落（跟著編輯即時變，不另存）；沒字就不顯示
    const detailTitle = (() => {
        if (!selectedShape) return null
        if (selectedShape.props.type === 'text') {
            const first = htmlLines(String(selectedShape.props.text ?? ''))[0]
            return first ? splitBracketPrefix(first) : null
        }
        return selectedItem ? splitBracketPrefix(selectedItem.title) : null
    })()

    return (
        <div
            ref={rootRef}
            data-inbox-root
            tabIndex={-1}
            onDragEnter={onDragEnter} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}
            style={{ position: 'absolute', inset: 0, display: 'flex', outline: 'none', background: T.inboxDetailBg, color: T.inboxBody }}
        >
            {/* ── 左：清單 ── */}
            <div style={{ width: listW, flexShrink: 0, display: 'flex', flexDirection: 'column', background: T.inboxListBg, borderRight: `1px solid ${T.inboxBorder}` }}>
                <div style={{ padding: '20px 16px 10px', display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{ fontSize: 22, fontWeight: 700, color: T.inboxTitle }}>收件匣</div>
                    <div style={{ fontSize: 15, color: T.inboxMuted }}>{allCount} 張</div>
                    <div style={{ flex: 1 }} />
                    <div style={{ position: 'relative' }}>
                        <button type="button" onClick={() => setAddOpen(o => !o)} style={{ ...btn, height: 38, fontSize: 16, padding: '0 14px' }}>＋ 新增</button>
                        {addOpen && (
                            <div role="menu" style={menuBox(220)} onMouseLeave={() => setAddOpen(false)}>
                                {ADD_MENU.map(m => (
                                    <MenuItem key={m.kind} onClick={() => addCard(m.kind)}>{m.label}</MenuItem>
                                ))}
                                {canPickInboxFiles() && (
                                    <>
                                        <div style={{ height: 1, background: T.inboxBorder, margin: '4px 0' }} />
                                        <MenuItem onClick={() => void uploadFiles()}>
                                            <div>上傳檔案</div>
                                            <div style={{ fontSize: 14, color: T.inboxMuted }}>可以一次選多個</div>
                                        </MenuItem>
                                    </>
                                )}
                            </div>
                        )}
                    </div>
                </div>
                <div style={{ padding: '0 16px 12px', display: 'flex', gap: 6 }}>
                    {([['all', '全部'], ['me', '我的'], ['claude', 'Claude 放的']] as const).map(([key, label]) => (
                        <button key={key} type="button" onClick={() => setFilter(key)} style={{
                            height: 30, padding: '0 11px', borderRadius: 20, fontSize: 14, cursor: 'pointer',
                            border: `1px solid ${filter === key ? T.inboxPrimary : T.inboxBorder}`,
                            background: filter === key ? T.inboxPrimary : 'transparent',
                            color: filter === key ? '#fff' : T.inboxBody, fontWeight: filter === key ? 700 : 400,
                        }}>{label} {filterCounts[key]}</button>
                    ))}
                </div>

                <div style={{ flex: 1, overflowY: 'auto', padding: '0 10px 16px' }}>
                    {items.length === 0 && (
                        <div style={{ padding: '24px 8px', fontSize: 16, color: T.inboxMuted }}>
                            {filter === 'all' ? '都處理完了' : '這裡沒有卡片'}
                        </div>
                    )}
                    {groups.map(g => (
                        <div key={g.key}>
                            {g.label && <div style={{ padding: '12px 6px 6px', fontSize: 14, fontWeight: 700, color: T.inboxMuted }}>{g.label}</div>}
                            {g.list.map(item => (
                                <InboxRow key={item.shapeId} item={item} selected={item.shapeId === selectedId} isDark={isDark} todayStr={todayStr}
                                    onClick={() => { setSelectedId(item.shapeId); rootRef.current?.focus() }} />
                            ))}
                        </div>
                    ))}

                    {processedCount > 0 && (
                        <div style={{ marginTop: 16, borderTop: `1px solid ${T.inboxBorder}`, paddingTop: 8 }}>
                            <button type="button" onClick={() => setProcessedOpen(o => !o)} style={{ ...plainBtn, width: '100%', textAlign: 'left', fontSize: 15, color: T.inboxMuted, padding: '8px 6px' }}>
                                {processedOpen ? '⌄' : '›'} 已處理 {log.length}{view.snoozed.length > 0 && ` ・ 延後中 ${view.snoozed.length}`}
                            </button>
                            {processedOpen && (
                                <div>
                                    {view.snoozed.map(s => (
                                        <ProcessedRow key={s.shapeId} title={s.title} sub={`延後到 ${dateLabel(s.snoozeUntil!)}`} actionLabel="拿回來" onAction={() => unsnooze(s.shapeId)} />
                                    ))}
                                    {log.map(e => (
                                        <ProcessedRow key={e.id} title={e.title}
                                            sub={`${e.action === 'moved' ? `移到「${e.targetBoardName}」` : e.action === 'task' ? '轉成任務' : '刪除'} ・ ${timeLabel(e.at, todayStr)}`}
                                            actionLabel="復原" onAction={() => void undoEntry(e)} />
                                    ))}
                                    <div style={{ padding: '6px', fontSize: 14, color: T.inboxMuted }}>已處理的保留 3 天</div>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* ── 右：詳情 ── */}
            <div ref={detailRef} className="inbox-detail" style={{ flex: 1, minWidth: 0, overflowY: 'auto', containerType: 'inline-size' }}>
                {!selectedShape || !selectedItem && !isNewSelected ? (
                    <div style={{ padding: '60px 28px', fontSize: 22, color: T.inboxMuted }}>
                        {items.length === 0 ? '都處理完了' : '從左邊選一張卡'}
                    </div>
                ) : (
                    <div style={{ width: '100%', maxWidth: 1200 + 28 * 2, margin: '0 auto', padding: '0 28px 28px', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', minHeight: '100%' }}>
                        {/* 按鈕列：上距 22，不加底色或框線；類型和日期靠最右。按鈕、標題、卡片整組最寬 1200、置中（2026-12-31 使用者拍板，取代修正 8 項 #6 的靠左） */}
                        <div style={{ marginTop: 22, display: 'flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}>
                            <ActionButton primary label="移到白板" kbd="M" onClick={() => setMoving(true)} />
                            {canTask && <ActionButton label="轉成任務" kbd="T" onClick={doTask} />}
                            <div style={{ position: 'relative' }}>
                                <ActionButton label="延後" kbd="L" onClick={() => setSnoozeOpen(o => !o)} />
                                {snoozeOpen && <SnoozeMenu isDark={isDark} todayStr={todayStr} onPick={doSnooze} onClose={() => setSnoozeOpen(false)} />}
                            </div>
                            <ActionButton label="保留" kbd="K" onClick={doKeep} />
                            <div style={{ width: 1, height: 26, background: T.inboxBorder, margin: '0 2px' }} />
                            <ActionButton danger label="刪除" kbd="D" onClick={doDelete} />
                            <div style={{ flex: 1, minWidth: 8 }} />
                            <div style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', display: 'flex', gap: 10, alignItems: 'baseline' }}>
                                <span style={{ fontSize: 14, color: T.inboxMuted }}>{typeLabel(selectedShape.props.type)}</span>
                                {selectedItem?.createdAt != null && <span style={{ fontSize: 15, color: T.inboxMuted, overflow: 'hidden', textOverflow: 'ellipsis' }}>{new Date(selectedItem.createdAt).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>}
                            </div>
                        </div>

                        {/* 寬度由外層管（最寬 1200） */}
                        <div style={{ width: '100%', flex: 1, display: 'flex', flexDirection: 'column' }}>
                        {selectedItem && selectedItem.keepCount >= KEEP_REMIND_AT && (
                            <div style={{ marginTop: 16, padding: '12px 16px', borderRadius: 10, background: T.inboxKeepBg, color: T.inboxKeepText, fontSize: 16, lineHeight: 1.6 }}>
                                這張已經保留 {selectedItem.keepCount} 次了。要不要移到白板、轉成任務或延後？（還是可以繼續保留）
                            </div>
                        )}
                        {selectedItem?.snoozeDue && (
                            <div style={{ marginTop: 16, fontSize: 15, color: T.inboxMuted }}>延後到 {dateLabel(selectedItem.snoozeUntil!)}，今天回來了</div>
                        )}

                        {detailTitle && (
                            <div style={{ marginTop: 18 }}>
                                {detailTitle.tag && <div style={{ fontSize: 16, color: T.inboxTag, lineHeight: 1.4, marginBottom: 4 }}>{detailTitle.tag}</div>}
                                <div style={{ fontSize: 26, fontWeight: 700, color: T.inboxTitle, lineHeight: 1.35, wordBreak: 'break-word' }}>{clipTitle(detailTitle.rest)}</div>
                            </div>
                        )}
                        <div style={{ marginTop: 18, flex: 1, display: 'flex', flexDirection: 'column' }}>
                            <InboxDetailBody editor={editor} shape={selectedShape} isNew={isNewSelected} />
                        </div>
                        </div>
                    </div>
                )}
            </div>

            {dragDepth > 0 && (
                <div style={{
                    position: 'absolute', inset: 12, borderRadius: 16, border: `3px dashed ${T.inboxPrimary}`,
                    background: isDark ? 'rgba(37,99,235,0.18)' : 'rgba(37,99,235,0.10)', pointerEvents: 'none',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                    <div style={{ padding: '18px 28px', borderRadius: 14, background: T.bgPanel, border: `1px solid ${T.inboxBorder}`, boxShadow: T.shadowLg, fontSize: 22, fontWeight: 700, color: T.inboxTitle, textAlign: 'center', lineHeight: 1.6 }}>
                        放開就加入收件匣
                        <div style={{ fontSize: 16, fontWeight: 400, color: T.inboxMuted }}>圖片 → 圖片卡、.md → 文字卡、其他 → 檔案卡</div>
                    </div>
                </div>
            )}

            <input ref={imageInputRef} type="file" accept="image/*" multiple style={{ display: 'none' }}
                onChange={e => {
                    const files = Array.from(e.target.files ?? [])
                    e.target.value = ''
                    if (files.length) void addImageFiles(editor, files).then(selectNew)
                }} />

            {moving && (
                <MoveCardModal large boards={boards} excludeBoardId={inboxBoardId} onSelect={doMove} onClose={() => setMoving(false)} />
            )}
        </div>
    )
}

// ── 小元件 ───────────────────────────────────────────────────────────────

function InboxRow({ item, selected, isDark, todayStr, onClick }: { item: InboxItem; selected: boolean; isDark: boolean; todayStr: string; onClick: () => void }) {
    const [hover, setHover] = useState(false)
    const type = item.type as CardType
    const color = TYPE_COLOR[type] ?? '#64748b'
    const { tag, rest } = splitBracketPrefix(item.title)
    return (
        <button type="button" onClick={onClick} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
            style={{
                width: '100%', minHeight: 68, padding: 10, borderRadius: 12, border: 'none', cursor: 'pointer', textAlign: 'left',
                display: 'flex', alignItems: 'center', gap: 12, marginBottom: 2,
                background: selected ? T.inboxSelected : hover ? T.inboxHover : 'transparent', color: T.inboxBody,
            }}>
            <div style={{ width: 38, height: 38, borderRadius: 10, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: isDark ? hexToRgba(color, 0.6) : color, color: '#fff' }}>
                <span style={{ zoom: 1.4, display: 'flex' }}><Icon name={CARD_TYPE_ICON[type] ?? 'cardText'} size="md" /></span>
            </div>
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 5 }}>
                <div style={{ fontSize: 16, lineHeight: 1.4, fontWeight: selected ? 700 : 500, color: T.inboxTitle, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{rest}</div>
                {/* 小字：【】標記（藍）· 第二段起的內容；只有一段時顯示類型 */}
                <div style={{ fontSize: 15, lineHeight: 1.4, color: T.inboxMuted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {tag && <span style={{ color: T.inboxTag }}>{tag}</span>}
                    {tag && ' · '}
                    {item.preview || typeLabel(item.type)}
                </div>
                {(item.snoozeDue || item.keepCount > 0) && (
                    <div style={{ display: 'flex', gap: 6 }}>
                        {item.snoozeDue && <Tag bg={T.inboxSelected} fg={T.inboxTitle}>延後到期</Tag>}
                        {item.keepCount > 0 && (
                            item.keepCount >= KEEP_WARN_AT
                                ? <Tag bg={T.inboxKeepBg} fg={T.inboxKeepText}>保留 {item.keepCount} 次</Tag>
                                : <Tag bg="transparent" fg={T.inboxMuted} border>保留 {item.keepCount} 次</Tag>
                        )}
                    </div>
                )}
            </div>
            <div style={{ fontSize: 15, color: T.inboxMuted, flexShrink: 0, alignSelf: 'flex-start', paddingTop: 2 }}>{timeLabel(item.createdAt, todayStr)}</div>
        </button>
    )
}

function Tag({ bg, fg, border, children }: { bg: string; fg: string; border?: boolean; children: React.ReactNode }) {
    return <span style={{ fontSize: 14, padding: '1px 8px', borderRadius: 6, background: bg, color: fg, border: border ? `1px solid ${T.inboxBorder}` : 'none' }}>{children}</span>
}

function ProcessedRow({ title, sub, actionLabel, onAction }: { title: string; sub: string; actionLabel: string; onAction: () => void }) {
    return (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 6px' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 16, color: T.inboxTitle, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</div>
                <div style={{ fontSize: 14, color: T.inboxMuted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sub}</div>
            </div>
            <button type="button" onClick={onAction} style={{ ...btn, height: 34, fontSize: 14, padding: '0 12px' }}>{actionLabel}</button>
        </div>
    )
}

function ActionButton({ label, kbd, onClick, primary, danger }: { label: string; kbd: string; onClick: () => void; primary?: boolean; danger?: boolean}) {
    return (
        <button type="button" onClick={onClick} title={`${label}（${kbd}）`} style={{
            ...btn, height: 42, borderRadius: 10, fontSize: 16, padding: '0 14px', flexShrink: 0,
            ...(primary ? { background: '#2563eb', color: '#fff', border: '1px solid #2563eb', fontWeight: 600 } : {}),
            ...(danger ? { color: T.inboxDanger } : {}),
        }}>
            {label}
            {/* 詳情窄於 600（視窗寬 1024）時用 CSS container query 藏起快捷鍵字母（index.css .inbox-kbd），按鈕才放得下；滑鼠移上去看得到 */}
            <span className="inbox-kbd" style={{ fontSize: 14, opacity: 0.75, marginLeft: 6 }}>{kbd}</span>
        </button>
    )
}

function SnoozeMenu({ isDark, todayStr, onPick, onClose }: { isDark: boolean; todayStr: string; onPick: (date: string) => void; onClose: () => void }) {
    const [custom, setCustom] = useState('')
    const min = addDays(todayStr, 1)
    return (
        <div role="menu" style={{ ...menuBox(240), left: 0, right: 'auto' }} onMouseLeave={onClose}>
            {SNOOZE_OPTIONS.map(o => {
                const date = snoozeDate(o.key, todayStr)
                return (
                    <MenuItem key={o.key} onClick={() => onPick(date)}>
                        <span>{o.label}</span><span style={{ float: 'right', color: T.inboxMuted, fontSize: 15 }}>{dateLabel(date)}</span>
                    </MenuItem>
                )
            })}
            <div style={{ height: 1, background: T.inboxBorder, margin: '4px 0' }} />
            <div style={{ padding: '8px 14px', fontSize: 15, color: T.inboxMuted }}>自訂日期</div>
            <div style={{ display: 'flex', gap: 6, padding: '0 14px 10px' }}>
                <input type="date" min={min} value={custom} onChange={e => setCustom(e.target.value)}
                    style={{ flex: 1, height: 36, fontSize: 15, borderRadius: 8, border: `1px solid ${T.inboxBorder}`, background: 'transparent', color: T.inboxTitle, padding: '0 8px', colorScheme: isDark ? 'dark' : 'light' }} />
                <button type="button" disabled={!custom || custom < min} onClick={() => onPick(custom)} style={{ ...btn, height: 36, fontSize: 15, padding: '0 12px', opacity: !custom || custom < min ? 0.5 : 1 }}>延後</button>
            </div>
        </div>
    )
}

function MenuItem({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
    const [hover, setHover] = useState(false)
    return (
        <div role="menuitem" onClick={onClick} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
            style={{ padding: '9px 14px', fontSize: 16, cursor: 'pointer', color: T.inboxTitle, background: hover ? T.inboxHover : 'transparent' }}>
            {children}
        </div>
    )
}

const btn: React.CSSProperties = {
    border: `1px solid ${T.inboxBorder}`, background: 'transparent', color: T.inboxTitle, borderRadius: 10, cursor: 'pointer',
    display: 'inline-flex', alignItems: 'center',
}
const plainBtn: React.CSSProperties = { border: 'none', background: 'transparent', cursor: 'pointer' }
function menuBox(width: number): React.CSSProperties {
    return {
        position: 'absolute', top: '110%', right: 0, width, zIndex: 50, padding: '4px 0', borderRadius: 10,
        background: T.bgPanel, border: `1px solid ${T.inboxBorder}`, boxShadow: T.shadowLg,
    }
}
