// src/components/card-shape/sub-components/TodoContent.tsx
import { useState, useRef, useCallback, useMemo, useEffect, useLayoutEffect } from 'react'
import type { RefObject } from 'react'
import { useEditor } from 'tldraw'
import { useIsDarkMode } from '@tldraw/editor'
import type { TLCardShape, TodoItem } from '../type/CardShape'
import { blockCanvasPointerDown } from '../nativeInputGuards'
import { isPastDue, isDueToday } from '../../../utils/dueStatus'
import { getTodayStr } from '../../../utils/date'
import { grownHeight, shrunkHeight } from '../../../utils/todoCardHeight'
import { T } from '../../../theme/tokens'
import { markUnsaved, registerPendingEdit } from '../../../utils/pendingEdits'
import { isPausedTodo, clearPauseOnCheck } from '../../../utils/todoPause'

// 常數定義
const ITEM_HEIGHT = 28
/** 編輯單項用的 textarea：跟著內容長高；Enter＝完成，不允許換行（待辦項目是一行字） */
const autoSize = (el: HTMLTextAreaElement | null) => {
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
}

/**
 * 卡片高度跟著內容走（2026-12-14 開發 8）：原本用「80 + 項目數 × 28」估，假設每項一行，
 * 長文字換行後會被擠出卡外。改量實際內容：內容比可視區高多少，卡片就長高多少。
 * - 只長不縮：避免量測抖動來回縮放；使用者手動拉高的高度也就自然保留。
 *   唯一的例外是離開編輯時收回編輯中多長的部分（useShrinkAfterEdit）。
 * - 不進 Ctrl+Z 歷史（history: 'ignore'）：剛打開白板就按 Ctrl+Z 不能動到高度（延續 v1.12.1）。
 * - jsdom 沒有 ResizeObserver，直接略過。
 */
function useAutoGrowHeight(
    editor: ReturnType<typeof useEditor>,
    id: TLCardShape['id'],
    viewportRef: RefObject<HTMLDivElement | null>,
    contentRef: RefObject<HTMLDivElement | null>,
) {
    useLayoutEffect(() => {
        const viewport = viewportRef.current
        const content = contentRef.current
        if (!viewport || !content || typeof ResizeObserver === 'undefined') return
        const measure = () => {
            // 寬度變了（出現捲軸、日期換行）textarea 要重算高度，不然長文字被裁一截
            content.querySelectorAll('textarea').forEach(autoSize)
            const shape = editor.getShape<TLCardShape>(id)
            if (!shape) return
            const nextH = grownHeight(content.offsetHeight, viewport.clientHeight, shape.props.h)
            if (nextH === null) return
            editor.run(() => {
                editor.updateShape({ id, type: 'card', props: { h: nextH } })
            }, { history: 'ignore' })
        }
        const ro = new ResizeObserver(measure)
        ro.observe(viewport)
        ro.observe(content)
        return () => ro.disconnect()
    }, [editor, id, viewportRef, contentRef])
}

/**
 * 進入編輯前的高度。放模組層而非 ref：有標籤的卡進出編輯時 CardContent 會換外層、TodoContent 重新掛載
 */
const heightBeforeEdit = new Map<string, number>()

/** 離開編輯時把編輯中多長的收回（不低於進入編輯前），見 shrunkHeight */
function useShrinkAfterEdit(
    editor: ReturnType<typeof useEditor>,
    id: TLCardShape['id'],
    isEditing: boolean,
    viewportRef: RefObject<HTMLDivElement | null>,
    contentRef: RefObject<HTMLDivElement | null>,
) {
    useLayoutEffect(() => {
        if (isEditing) {
            if (!heightBeforeEdit.has(id)) {
                const h = editor.getShape<TLCardShape>(id)?.props.h
                if (h !== undefined) heightBeforeEdit.set(id, h)
            }
            return
        }
        const floor = heightBeforeEdit.get(id)
        heightBeforeEdit.delete(id)
        const viewport = viewportRef.current
        const content = contentRef.current
        const shape = editor.getShape<TLCardShape>(id)
        if (floor === undefined || !viewport || !content || !shape) return
        const nextH = shrunkHeight(content.offsetHeight, viewport.clientHeight, shape.props.h, floor)
        if (nextH === null) return
        editor.run(() => {
            editor.updateShape({ id, type: 'card', props: { h: nextH } })
        }, { history: 'ignore' })
    }, [editor, id, isEditing, viewportRef, contentRef])
}


// 到期日狀態計算。顏色跟任務中心的截止日標籤同一組（對比 6 以上，深色模式會跟著換）
const getDueDateStatus = (dueDate: string | undefined): { label: string; color: string; bg: string } | null => {
    if (!dueDate) return null
    const todayStr = getTodayStr()
    if (isPastDue(dueDate, todayStr)) return { label: '逾期', color: T.dueOverdueTagText, bg: T.dueOverdueTagBg }
    if (isDueToday(dueDate, todayStr)) return { label: '今天', color: T.dueTodayTagText, bg: T.dueTodayTagBg }
    const diffMs = new Date(dueDate + 'T00:00:00').getTime() - new Date(todayStr + 'T00:00:00').getTime()
    const diffDays = Math.round(diffMs / 86400000)
    if (diffDays <= 7) return { label: `${diffDays}天後`, color: T.dueWeekTagText, bg: T.dueWeekTagBg }
    const [, m, d] = dueDate.split('-')
    return { label: `${parseInt(m)}/${parseInt(d)}`, color: T.dueLaterTagText, bg: T.dueLaterTagBg }
}

const tagBorder = (color: string) => `1px solid color-mix(in srgb, ${color} 25%, transparent)`

interface TodoContentProps {
    shape: TLCardShape
    isEditing: boolean
    exitEdit: () => void
}

export const TodoContent = ({ shape, isEditing, exitEdit }: TodoContentProps) => {
    const editor = useEditor()
    const { id, props } = shape
    const todos = useMemo(() => props.todos ?? [], [props.todos])
    // 深底＝深色卡，或夜間模式（2026-10-01 起卡片底色跟著主題變深，見 CARD_COLORS.darkBg）。
    // 原本只看深色卡，夜間的一般待辦卡是深底配寫死的 #333。
    const isDarkMode = useIsDarkMode() // hook 不能放進 || 後面（會被短路＝條件式呼叫）
    const isDarkSurface = props.color === 'dark' || isDarkMode
    const textColor = isDarkSurface ? '#e2e8f0' : '#333'
    const mutedColor = isDarkSurface ? '#94a3b8' : '#6b7280'
    const borderColor = isDarkSurface ? '#334155' : '#eee'

    const containerRef = useRef<HTMLDivElement>(null)
    const listRef = useRef<HTMLDivElement>(null)
    const listContentRef = useRef<HTMLDivElement>(null)
    const [newText, setNewText] = useState('')
    useAutoGrowHeight(editor, id, listRef, listContentRef)
    useShrinkAfterEdit(editor, id, isEditing, listRef, listContentRef)

    // 高度交給 useAutoGrowHeight，這裡只改內容。改完馬上切換白板也要存得到 ⇒ markUnsaved
    const save = useCallback((props: { todos: TodoItem[] } | { text: string }) => {
        editor.updateShape({ id, type: 'card', props })
        markUnsaved(editor.store)
    }, [editor, id])
    const updateTodos = useCallback((todos: TodoItem[]) => save({ todos }), [save])

    // 一律從 editor 讀最新的：離開卡片時「存打到一半的新項目」和「存改過的文字」會接連發生，
    // 拿 render 當下那份 todos 來改，後面那次會把前面那次蓋掉
    const latestTodos = useCallback(() => editor.getShape<TLCardShape>(id)?.props.todos ?? [], [editor, id])

    const toggle = useCallback((todoId: string) => {
        // 勾掉時一併清掉暫緩
        const updated = latestTodos().map(t => t.id === todoId ? clearPauseOnCheck({ ...t, checked: !t.checked }) : t)
        updateTodos(updated)
    }, [latestTodos, updateTodos])

    const newTextRef = useRef(newText)
    newTextRef.current = newText
    /** 有加成項目回 true */
    const addTodo = useCallback((): boolean => {
        const trimmed = newTextRef.current.trim()
        if (!trimmed || !editor.getShape(id)) return false
        newTextRef.current = '' // 離開時可能連續呼叫兩次，別加成兩項
        const newTodo: TodoItem = { id: `todo_${Date.now()}`, text: trimmed, checked: false }
        updateTodos([...latestTodos(), newTodo])
        setNewText('')
        return true
    }, [editor, id, latestTodos, updateTodos])

    const deleteTodo = useCallback((todoId: string) => {
        const updated = latestTodos().filter(t => t.id !== todoId)
        updateTodos(updated)
        requestAnimationFrame(() => containerRef.current?.focus())
    }, [latestTodos, updateTodos])

    const updateTodoText = useCallback((todoId: string, text: string) => {
        const updated = latestTodos().map(t => t.id === todoId ? { ...t, text } : t)
        updateTodos(updated)
    }, [latestTodos, updateTodos])

    const updateTodoDueDate = useCallback((todoId: string, dueDate: string | undefined) => {
        const updated = latestTodos().map(t => t.id === todoId ? { ...t, dueDate: dueDate || null } : t)
        updateTodos(updated)
    }, [latestTodos, updateTodos])

    const updateTitle = useCallback((text: string) => {
        save({ text })
    }, [save])

    // 焦點離開**整張卡**才結束編輯。監聽掛在卡片根節點（tldraw 的 [data-shape-type]）的原生 focusout，
    // 不掛在清單容器的 React onBlur：狀態／優先級／標籤那條 CardPropsBar 是清單的兄弟節點（CardShapeUtil
    // 疊在上方）。原本只看清單範圍 → 點優先級＝焦點「離開」→ 立刻退出編輯、屬性列消失，永遠選不到；
    // 而焦點停在屬性列時再點畫布，也沒有任何 onBlur 會觸發退出（2026-09-30 使用者回報、CDP 重現）。
    // focusout 會冒泡，清單裡的 input、date、checkbox 與屬性列的 select 一律由這裡接。
    const exitRef = useRef(exitEdit)
    exitRef.current = exitEdit
    useEffect(() => {
        if (!isEditing) return
        const cardRoot = containerRef.current?.closest('[data-shape-type]') ?? containerRef.current
        if (!cardRoot) return
        const onFocusOut = (e: FocusEvent) => {
            if (cardRoot.contains(e.relatedTarget as Node | null)) return
            addTodo() // 新項目打到一半就點外面：照樣存起來
            exitRef.current()
            if (editor.getEditingShapeId() === id) editor.setEditingShape(null)
        }
        cardRoot.addEventListener('focusout', onFocusOut as EventListener)
        return () => cardRoot.removeEventListener('focusout', onFocusOut as EventListener)
    }, [isEditing, editor, id, addTodo])
    // 按 Esc 離開、收件匣換到別張卡：沒有 focusout，靠這裡存
    useEffect(() => { if (isEditing) return () => { addTodo() } }, [isEditing, addTodo])
    // 切換白板、關閉視窗：存檔可能比上面的 cleanup 早，讓存檔那邊也叫得到（見 pendingEdits）
    useEffect(() => { if (isEditing) return registerPendingEdit(editor.store, addTodo) }, [isEditing, editor, addTodo])

    return (
        <div
            ref={containerRef}
            className="todo-container"
            tabIndex={-1}
            style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
                // height:100% 給非 flex 的外層用；在卡片的 flex 欄裡（編輯時上方多一條屬性列）改由
                // flex 只吃剩下的高度，否則內容會超出卡底被裁掉、自動長高也量不到（開發 8 實機抓到）
                height: '100%', flex: '1 1 0', minHeight: 0,
                outline: 'none',
                padding: '14px 16px'
            }}
            onPointerDown={(e) => { if (isEditing) e.stopPropagation() }}
        >
            {/* 標題區域 */}
            {isEditing ? (
                <input
                    autoFocus
                    defaultValue={props.text}
                    onPointerDown={(e) => e.stopPropagation()}
                    // 邊打邊存（同便利貼），不等 onBlur：點卡片外面時，上面的原生 focusout 會先結束編輯、
                    // 輸入框被卸載，React 的 onBlur 根本不會跑，改的字就不見了（2026-12-31）
                    onChange={(e) => updateTitle(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur()
                        if (e.key === 'Escape') {
                            exitEdit()
                            editor.setEditingShape(null)
                        }
                    }}
                    placeholder="待辦事項標題..."
                    style={{
                        border: 'none', borderBottom: `2px solid ${textColor}`, padding: 4, outline: 'none',
                        fontWeight: 'bold', fontSize: 16, backgroundColor: 'transparent', color: textColor
                    }}
                />
            ) : (
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 'bold', color: textColor }}>
                    {props.text || '待辦事項'}
                </h3>
            )}

            {/* 列表區域 */}
            {/* 不用捲軸：卡片會長到裝得下；捲軸忽隱忽現會改變寬度、害 textarea 高度算錯 */}
            <div ref={listRef} style={{ overflow: 'hidden', flexGrow: 1, minHeight: 0 }}>
             <div ref={listContentRef} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {todos.map(t => {
                    // 已完成的不再標逾期／今天（同任務中心）
                    const dueDateStatus = t.checked ? null : getDueDateStatus(t.dueDate ?? undefined)
                    const paused = isPausedTodo(t)
                    return (
                        <div key={t.id} data-todo-id={t.id} title={paused ? '暫緩中（右鍵可恢復）' : undefined} style={{ display: 'flex', alignItems: 'flex-start', gap: 6, minHeight: ITEM_HEIGHT, flexWrap: isEditing ? 'wrap' : 'nowrap' }}>
                            <input
                                type="checkbox"
                                checked={t.checked}
                                onChange={() => toggle(t.id)}
                                onPointerDown={(e) => e.stopPropagation()}
                                style={{ cursor: isEditing ? 'pointer' : 'default', transform: 'scale(1.1)', flexShrink: 0, marginTop: 6 }}
                            />

                            {isEditing ? (
                                <>
                                    <textarea
                                        ref={autoSize}
                                        rows={1}
                                        defaultValue={t.text}
                                        // 邊打邊存，理由同標題
                                        onChange={(e) => {
                                            autoSize(e.currentTarget)
                                            // 貼上的換行收成空白：待辦項目是一行字
                                            updateTodoText(t.id, e.target.value.replace(/\s*\n\s*/g, ' '))
                                        }}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() }
                                        }}
                                        onPointerDown={(e) => e.stopPropagation()}
                                        style={{
                                            border: 'none', outline: 'none', fontSize: 15, background: 'transparent',
                                            textDecoration: t.checked ? 'line-through' : 'none',
                                            color: t.checked ? mutedColor : textColor,
                                            // 窄卡（預設 240）放不下文字＋日期時，日期與 × 換到下一行，文字框不被擠成一條
                                            flex: '1 1 120px', minWidth: 0, resize: 'none', overflow: 'hidden',
                                            fontFamily: 'inherit', lineHeight: 1.45, padding: '3px 0',
                                            overflowWrap: 'anywhere',
                                        }}
                                    />
                                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6, marginLeft: 'auto', flexShrink: 0 }}>
                                    {/* 日期選擇器 */}
                                    <input
                                        ref={blockCanvasPointerDown}
                                        type="date"
                                        value={t.dueDate ?? ''}
                                        onChange={(e) => updateTodoDueDate(t.id, e.target.value || undefined)}
                                        onPointerDown={(e) => e.stopPropagation()}
                                        title="設定截止日"
                                        style={{
                                            border: dueDateStatus ? tagBorder(dueDateStatus.color) : '1px solid #e8e8e8',
                                            outline: 'none',
                                            fontSize: 11,
                                            color: dueDateStatus ? dueDateStatus.color : '#6b7280',
                                            background: dueDateStatus ? dueDateStatus.bg : '#fafafa',
                                            borderRadius: 4,
                                            padding: '1px 3px',
                                            cursor: 'pointer',
                                            flexShrink: 0,
                                            width: 108, marginTop: 4,
                                        }}
                                    />
                                    <button
                                        onClick={() => deleteTodo(t.id)}
                                        onPointerDown={(e) => e.stopPropagation()}
                                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: mutedColor, fontSize: 18, flexShrink: 0, lineHeight: 1, marginTop: 4 }}
                                    >
                                        &times;
                                    </button>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <span style={{
                                        flex: 1, fontSize: 15,
                                        textDecoration: t.checked ? 'line-through' : 'none',
                                        color: t.checked || paused ? mutedColor : textColor,
                                        fontStyle: paused ? 'italic' : 'normal',
                                        lineHeight: 1.45, padding: '3px 0',
                                        whiteSpace: 'normal', overflowWrap: 'anywhere', minWidth: 0,
                                    }}>
                                        {paused && '⏸ '}{t.text}
                                    </span>
                                    {/* 到期日 badge（未完成、沒暫緩才顯示） */}
                                    {dueDateStatus && !t.checked && !paused && (
                                        <span style={{
                                            fontSize: 14, fontWeight: 500,
                                            color: dueDateStatus.color,
                                            background: dueDateStatus.bg,
                                            borderRadius: 4,
                                            padding: '1px 5px',
                                            flexShrink: 0,
                                            border: tagBorder(dueDateStatus.color),
                                            whiteSpace: 'nowrap', marginTop: 4,
                                        }}>
                                            {dueDateStatus.label}
                                        </span>
                                    )}
                                </>
                            )}
                        </div>
                    )
                })}

                {/* 新增項目區域 */}
                {isEditing && (
                    <div style={{ display: 'flex', gap: 8, marginTop: 12, paddingTop: 8, borderTop: `1px solid ${borderColor}` }}>
                        <button
                            onClick={addTodo}
                            onPointerDown={(e) => e.stopPropagation()}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 18, color: textColor }}
                        >
                            +
                        </button>
                        <input
                            type="text"
                            value={newText}
                            onChange={(e) => setNewText(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') addTodo() }}
                            onPointerDown={(e) => e.stopPropagation()}
                            placeholder="新增項目..."
                            style={{ flexGrow: 1, border: 'none', borderBottom: `1px dashed ${mutedColor}`, background: 'transparent', fontSize: 14, color: textColor }}
                        />
                    </div>
                )}
             </div>
            </div>
        </div>
    )
}
