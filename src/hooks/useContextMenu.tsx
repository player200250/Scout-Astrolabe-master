// src/hooks/useContextMenu.tsx
// useContextMenu hook（從 ContextMenu.tsx 拆出，避免 component 與 hook/util 混在同一檔案）

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Editor, TLShapeId } from 'tldraw'
import { STICKY_COLORS, STICKY_COLOR_LIST } from '../components/card-shape/type/CardShape'
import type { CardColor, TLCardShape, StickyColor, CardStatusType, PriorityType } from '../components/card-shape/type/CardShape'
import { db } from '../db'
import type { TemplateRecord } from '../db'
import { saveCardToTrash, getCardPreview } from '../utils/trashUtils'
import { sanitizeCardProps } from '../utils/snapshot'
import type { SnapshotShapeProps } from '../utils/snapshot'
import { canAttachFile } from '../platform/fileStore'
import { ContextMenuUI, SaveTemplateModal, BatchAddTagModal } from '../components/ContextMenu'
import type { MenuItem } from '../components/ContextMenu'
import type { IconName } from '../components/ui/icons'
import { alignShapes } from '../utils/align'
import { isPausedTodo, setPausedInTodos } from '../utils/todoPause'
import { getTodayStr } from '../utils/date'
import { unstageToStaging } from '../utils/stagingEditor'

// ── Alignment helpers ───────────────────────────────────────────────────────

// 對齊本身在 utils/align.ts（與左側工具列共用）
type DistributeAxis = 'x' | 'y'

function distributeShapes(editor: Editor, ids: TLShapeId[], axis: DistributeAxis) {
    const shapes: TLCardShape[] = []
    for (const id of ids) {
        const s = editor.getShape(id)
        if (s?.type === 'card') shapes.push(s as unknown as TLCardShape)
    }
    if (shapes.length < 3) return

    editor.batch(() => {
        if (axis === 'x') {
            const sorted = [...shapes].sort((a, b) => a.x - b.x)
            const last = sorted[sorted.length - 1]
            const span = last.x + last.props.w - sorted[0].x
            const totalW = sorted.reduce((sum, s) => sum + s.props.w, 0)
            const gap = (span - totalW) / (sorted.length - 1)
            let cursor = sorted[0].x
            editor.updateShapes(sorted.map(s => {
                const x = cursor
                cursor += s.props.w + gap
                return { id: s.id, type: 'card' as const, x }
            }))
        } else {
            const sorted = [...shapes].sort((a, b) => a.y - b.y)
            const last = sorted[sorted.length - 1]
            const span = last.y + last.props.h - sorted[0].y
            const totalH = sorted.reduce((sum, s) => sum + s.props.h, 0)
            const gap = (span - totalH) / (sorted.length - 1)
            let cursor = sorted[0].y
            editor.updateShapes(sorted.map(s => {
                const y = cursor
                cursor += s.props.h + gap
                return { id: s.id, type: 'card' as const, y }
            }))
        }
    })
}

// ── Batch card-prop helpers ─────────────────────────────────────────────────

function setBatchStatus(editor: Editor, ids: TLShapeId[], cardStatus: CardStatusType) {
    editor.batch(() => {
        editor.updateShapes(ids.map(id => ({ id, type: 'card' as const, props: { cardStatus } })))
    })
}

function setBatchPriority(editor: Editor, ids: TLShapeId[], priority: PriorityType) {
    editor.batch(() => {
        editor.updateShapes(ids.map(id => ({ id, type: 'card' as const, props: { priority } })))
    })
}

/** 為每張卡片附加標籤（去重，不覆蓋既有標籤；已有該標籤的卡片跳過） */
function addBatchTag(editor: Editor, ids: TLShapeId[], tag: string) {
    editor.batch(() => {
        const updates = ids.flatMap(id => {
            const s = editor.getShape(id)
            if (s?.type !== 'card') return []
            const existing = (s as unknown as TLCardShape).props.tags ?? []
            if (existing.includes(tag)) return []
            return [{ id, type: 'card' as const, props: { tags: [...existing, tag] } }]
        })
        if (updates.length) editor.updateShapes(updates)
    })
}

// ── Table helpers ───────────────────────────────────────────────────────────

function tableCellId() {
    return `cell_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
}

/** 設定表格欄數：增欄補空格、減欄截斷（資料遺失由呼叫端先確認）。 */
function setTableColumns(editor: Editor, shapeId: TLShapeId, newCols: number) {
    const shape = editor.getShape(shapeId) as unknown as TLCardShape | undefined
    if (!shape || shape.props.type !== 'table') return
    const rows = shape.props.tableData ?? []
    const newRows = rows.map(row => {
        const cells = row.cells
        if (newCols > cells.length) {
            const add = Array.from({ length: newCols - cells.length }, () => ({ id: tableCellId(), content: '' }))
            return { ...row, cells: [...cells, ...add] }
        }
        if (newCols < cells.length) return { ...row, cells: cells.slice(0, newCols) }
        return row
    })
    editor.updateShape({ id: shapeId, type: 'card', props: { tableData: newRows, tableCols: newCols } })
}

// ── Built-in templates ──────────────────────────────────────────────────────

const BUILTIN_TEMPLATES: { icon: IconName; name: string; w: number; h: number; content: string }[] = [
    {
        icon: 'tmplMeeting',
        name: '會議記錄',
        w: 280, h: 320,
        content: '<h2>會議記錄</h2><p><strong>日期：</strong></p><p><strong>參與者：</strong></p><p><strong>討論重點</strong></p><p></p><p><strong>待辦事項</strong></p><p></p>',
    },
    {
        icon: 'tmplReading',
        name: '讀書筆記',
        w: 280, h: 380,
        content: '<h2>讀書筆記</h2><p><strong>書名：</strong></p><p><strong>重點摘要</strong></p><p></p><p><strong>我的想法</strong></p><p></p><p><strong>行動</strong></p><p></p>',
    },
    {
        icon: 'tmplDebug',
        name: '問題拆解',
        w: 280, h: 380,
        content: '<h2>問題拆解</h2><p><strong>問題描述：</strong></p><p><strong>可能原因</strong></p><p></p><p><strong>嘗試方案</strong></p><p></p><p><strong>結果</strong></p><p></p>',
    },
    {
        icon: 'tmplGoal',
        name: '目標設定',
        w: 280, h: 320,
        content: '<h2>目標設定</h2><p><strong>目標：</strong></p><p><strong>為什麼重要：</strong></p><p><strong>行動步驟</strong></p><p></p><p><strong>截止日：</strong></p>',
    },
    {
        icon: 'tmplIdea',
        name: '想法捕捉',
        w: 280, h: 260,
        content: '<h2>想法捕捉</h2><p><strong>想法：</strong></p><p><strong>背景：</strong></p><p><strong>下一步：</strong></p>',
    },
]

function getDefaultTemplateName(html: string): string {
    const h2 = html.match(/<h2[^>]*>(.*?)<\/h2>/i)
    if (h2) return h2[1].replace(/<[^>]+>/g, '').trim()
    const p = html.match(/<p[^>]*>(.*?)<\/p>/i)
    if (p) {
        const text = p[1].replace(/<[^>]+>/g, '').trim()
        if (text) return text.slice(0, 20)
    }
    return '自訂模板'
}

// ── useContextMenu hook ─────────────────────────────────────────────────────

export interface UseContextMenuOptions {
    editor: Editor | null
    createTextCard: (x?: number, y?: number) => void
    createTodoCard: (x?: number, y?: number) => void
    createLinkCard: (x?: number, y?: number) => void
    createHeadingCard?: (x?: number, y?: number) => void
    createStickyCard?: (color: StickyColor, x?: number, y?: number) => void
    createTableCard?: (cols: number, x?: number, y?: number) => void
    createColorCard?: (x?: number, y?: number) => void
    createFileCard?: (x?: number, y?: number) => void
    openImageInput: () => void
    // Required — always passed from WhiteboardTools
    createTextCardWithContent: (x: number, y: number, content: string, w?: number, h?: number) => void
    isInboxBoard?: boolean
    onMoveCard?: (shapeIds: string[]) => void
    boardId?: string
    boardName?: string
    onCardTrashed?: () => void
    onBeforeDeleteCard?: (shapeId: string) => void
}

export function useContextMenu({
    editor,
    createTextCard,
    createTodoCard,
    createLinkCard,
    createHeadingCard,
    createStickyCard,
    createTableCard,
    createColorCard,
    createFileCard,
    openImageInput,
    createTextCardWithContent,
    isInboxBoard,
    onMoveCard,
    boardId,
    boardName,
    onCardTrashed,
    onBeforeDeleteCard,
}: UseContextMenuOptions) {
    const [saveTemplateState, setSaveTemplateState] = useState<{ defaultName: string; cardContent: string } | null>(null)
    const [batchTagState, setBatchTagState] = useState<{ ids: TLShapeId[] } | null>(null)

    const [menu, setMenu] = useState<{
        x: number; y: number; items: MenuItem[]
        showColorPicker?: boolean
        onColorPick?: (color: CardColor) => void
        currentColor?: CardColor
        isSticky?: boolean
    } | null>(null)

    // Ref keeps latest templates visible to the event handler closure without re-registering the listener
    const customTemplatesRef = useRef<TemplateRecord[]>([])

    const refreshTemplates = useCallback(async () => {
        try {
            const rows: TemplateRecord[] = await db.table('templates').orderBy('createdAt').reverse().toArray()
            customTemplatesRef.current = rows
        } catch {
            customTemplatesRef.current = []
        }
    }, [])

    useEffect(() => { refreshTemplates() }, [refreshTemplates])

    const handleSaveTemplate = useCallback(async (name: string, content: string) => {
        setSaveTemplateState(null)
        try {
            await db.table('templates').put({
                id: `tmpl_${Date.now()}`,
                name,
                content,
                createdAt: Date.now(),
            } satisfies TemplateRecord)
            await refreshTemplates()
        } catch (err) {
            console.error('[Template] 儲存失敗', err)
        }
    }, [refreshTemplates])

    useEffect(() => {
        if (!editor) return

        const handleContextMenu = (e: MouseEvent) => {
            if ((e.target as Element)?.closest('[data-sidebar]')) return
            e.preventDefault()
            e.stopPropagation()

            const screenPoint = { x: e.clientX, y: e.clientY }
            const canvasPoint = editor.screenToPage(screenPoint)
            const hitShape = editor.getShapeAtPoint(canvasPoint)
            const isCard = hitShape?.type === 'card'

            if (isCard && hitShape) {
                const shape = hitShape as unknown as TLCardShape
                const cardType = shape.props.type
                const isLink = cardType === 'link'
                const isText = cardType === 'text'
                const isSticky = cardType === 'sticky'
                const isTable = cardType === 'table'
                const currentColor: CardColor = shape.props.color

                const selectedIds = editor.getSelectedShapeIds()
                const isInMultiSelect = selectedIds.includes(hitShape.id) && selectedIds.length > 1
                const idsToOperate: TLShapeId[] = isInMultiSelect
                    ? [...selectedIds].filter(id => editor.getShape(id)?.type === 'card')
                    : [hitShape.id]
                const opCount = idsToOperate.length

                const items: MenuItem[] = [
                    {
                        icon: 'zoomToCard',
                        label: '縮放至此卡片',
                        action: () => {
                            editor.select(hitShape.id)
                            editor.zoomToSelection({ animation: { duration: 300 } })
                        },
                    },
                    {
                        icon: 'duplicate',
                        label: opCount > 1 ? `複製 ${opCount} 張卡片` : '複製卡片',
                        action: () => {
                            editor.duplicateShapes(idsToOperate, { x: 20, y: 20 })
                        },
                    },
                ]

                if (opCount > 1) {
                    // 對齊／均分改用 lucide 的 Align* 系列：原本的 ⬅↔➡ 只是方向箭頭，
                    // 「水平置中」與「水平均分」共用同一個 ↔ ＝ 兩個不同操作長得一模一樣。
                    const alignSubmenu: MenuItem[] = [
                        { icon: 'alignLeft', label: '靠左對齊',  action: () => alignShapes(editor, idsToOperate, 'left') },
                        { icon: 'alignCenterX', label: '水平置中',  action: () => alignShapes(editor, idsToOperate, 'centerX') },
                        { icon: 'alignRight', label: '靠右對齊',  action: () => alignShapes(editor, idsToOperate, 'right') },
                        { icon: 'alignTop', label: '靠上對齊',  action: () => alignShapes(editor, idsToOperate, 'top') },
                        { icon: 'alignCenterY', label: '垂直置中',  action: () => alignShapes(editor, idsToOperate, 'centerY') },
                        { icon: 'alignBottom', label: '靠下對齊',  action: () => alignShapes(editor, idsToOperate, 'bottom') },
                        ...(opCount >= 3 ? [
                            { icon: 'distributeX', label: '水平均分', divider: true, action: () => distributeShapes(editor, idsToOperate, 'x') } as MenuItem,
                            { icon: 'distributeY', label: '垂直均分', action: () => distributeShapes(editor, idsToOperate, 'y') } as MenuItem,
                        ] : []),
                    ]
                    items.push({
                        icon: 'alignGroup',
                        label: '對齊',
                        divider: true,
                        action: () => {},
                        submenu: alignSubmenu,
                    })

                    const statusSubmenu: MenuItem[] = [
                        { icon: 'statusTodo', label: '待辦',   action: () => setBatchStatus(editor, idsToOperate, 'todo') },
                        { icon: 'statusInProgress', label: '進行中', action: () => setBatchStatus(editor, idsToOperate, 'in-progress') },
                        { icon: 'done', label: '完成',   action: () => setBatchStatus(editor, idsToOperate, 'done') },
                        { icon: 'statusNone', label: '清除狀態', divider: true, action: () => setBatchStatus(editor, idsToOperate, 'none') },
                    ]
                    items.push({
                        icon: 'stats',
                        label: `批次設定狀態（${opCount}）`,
                        divider: true,
                        action: () => {},
                        submenu: statusSubmenu,
                    })

                    const prioritySubmenu: MenuItem[] = [
                        { icon: 'priorityHigh', label: '高', action: () => setBatchPriority(editor, idsToOperate, 'high') },
                        { icon: 'priorityMedium', label: '中', action: () => setBatchPriority(editor, idsToOperate, 'medium') },
                        { icon: 'priorityLow', label: '低', action: () => setBatchPriority(editor, idsToOperate, 'low') },
                        { icon: 'priorityNone', label: '清除優先級', divider: true, action: () => setBatchPriority(editor, idsToOperate, 'none') },
                    ]
                    items.push({
                        icon: 'priority',
                        label: `批次設定優先級（${opCount}）`,
                        action: () => {},
                        submenu: prioritySubmenu,
                    })

                    items.push({
                        icon: 'tag',
                        label: `批次附加標籤（${opCount}）`,
                        action: () => {
                            setMenu(null)
                            setBatchTagState({ ids: idsToOperate })
                        },
                    })
                }

                if (isLink) {
                    items.push({
                        icon: 'edit',
                        label: '編輯連結',
                        divider: true,
                        action: () => {
                            editor.updateShape({
                                id: hitShape.id, type: 'card',
                                props: { state: 'editing', linkEmbedUrl: null },
                            })
                        },
                    })
                }

                // 表格卡片：標題列開關（未設視為開啟）+ 欄數切換
                if (isTable) {
                    const headerOn = shape.props.tableHeaderRow ?? true
                    items.push({
                        icon: headerOn ? 'checkboxOn' : 'checkboxOff',
                        label: headerOn ? '關閉標題列' : '開啟標題列',
                        divider: true,
                        action: () => {
                            editor.updateShape({
                                id: hitShape.id, type: 'card',
                                props: { tableHeaderRow: !headerOn },
                            })
                        },
                    })

                    const curCols = shape.props.tableCols ?? 3
                    const colSubmenu: MenuItem[] = ([2, 3, 4] as const).map(n => ({
                        icon: n === curCols ? 'radioOn' : 'radioOff',
                        label: `${n} 欄`,
                        action: () => {
                            if (n < curCols) {
                                const rows = shape.props.tableData ?? []
                                const willLose = rows.some(r => r.cells.slice(n).some(c => c.content.trim() !== ''))
                                if (willLose && !window.confirm(`縮減為 ${n} 欄會刪除最右側欄位的資料，確定嗎？`)) return
                            }
                            setTableColumns(editor, hitShape.id, n)
                        },
                    }))
                    items.push({ icon: 'cardTable', label: '欄數', action: () => {}, submenu: colSubmenu })
                }

                // 待辦卡：暫緩（⏸）／恢復。右鍵點在某一項上＝那一項；另有整張卡的版本。
                // 走 editor.updateShape：可 Ctrl+Z，自動存檔照常
                if (cardType === 'todo' && !isInMultiSelect) {
                    const todos = shape.props.todos ?? []
                    const setPaused = (target: string | 'all', paused: boolean) => {
                        const next = setPausedInTodos(todos, target, paused, getTodayStr())
                        if (next !== todos) editor.updateShape({ id: hitShape.id, type: 'card', props: { todos: next } })
                    }
                    const rowId = (e.target as Element | null)?.closest('[data-todo-id]')?.getAttribute('data-todo-id')
                    const row = rowId ? todos.find(t => t.id === rowId) : undefined
                    const pauseItems: MenuItem[] = []
                    if (row && !row.checked) {
                        pauseItems.push(isPausedTodo(row)
                            ? { icon: 'play', label: '恢復這項', action: () => setPaused(row.id, false) }
                            : { icon: 'pause', label: '暫緩這項', action: () => setPaused(row.id, true) })
                    }
                    if (todos.some(t => !t.checked && !isPausedTodo(t))) {
                        pauseItems.push({ icon: 'pause', label: '暫緩整張卡未完成的項目', action: () => setPaused('all', true) })
                    }
                    if (todos.some(isPausedTodo)) {
                        pauseItems.push({ icon: 'play', label: '恢復整張卡的暫緩項目', action: () => setPaused('all', false) })
                    }
                    if (pauseItems.length > 0) {
                        pauseItems[0] = { ...pauseItems[0], divider: true }
                        items.push(...pauseItems)
                    }
                }

                // 存為模板：僅限純文字卡片
                if (isText) {
                    const cardContent: string = shape.props?.text ?? ''
                    items.push({
                        icon: 'star',
                        label: '存為模板',
                        divider: true,
                        action: () => {
                            setMenu(null)
                            setSaveTemplateState({ defaultName: getDefaultTemplateName(cardContent), cardContent })
                        },
                    })
                }

                // 收回暫存區（放上白板的反向）。收件匣沒有暫存區
                if (!isInboxBoard) {
                    items.push({
                        icon: 'restage',
                        label: opCount > 1 ? `收回 ${opCount} 張到暫存區` : '收回暫存區',
                        divider: true,
                        action: () => { unstageToStaging(editor, idsToOperate, boardName || '這塊白板', Date.now()) },
                    })
                }

                if (onMoveCard) {
                    items.push({
                        icon: 'moveToBoard',
                        label: opCount > 1 ? `移動 ${opCount} 張到白板...` : '移到白板...',
                        divider: true,
                        action: () => onMoveCard(idsToOperate),
                    })
                }

                items.push({
                    icon: 'trash',
                    label: opCount > 1 ? `刪除 ${opCount} 張卡片` : '刪除卡片',
                    danger: true,
                    divider: !isInboxBoard && !isLink && !isText,
                    action: () => {
                        for (const id of idsToOperate) {
                            onBeforeDeleteCard?.(id)
                            const rawShape = editor.getShape(id)
                            if (!rawShape) continue
                            const card = rawShape as unknown as TLCardShape
                            const sanitizedData = {
                                ...rawShape,
                                props: sanitizeCardProps(rawShape.props as unknown as SnapshotShapeProps),
                            }
                            saveCardToTrash(
                                id,
                                sanitizedData,
                                boardId ?? '',
                                boardName ?? '',
                                card.props.type,
                                getCardPreview(card as unknown as { props: Record<string, unknown> }),
                            ).then(() => onCardTrashed?.())
                        }
                        editor.deleteShapes(idsToOperate)
                    },
                })

                setMenu({
                    x: e.clientX, y: e.clientY, items,
                    showColorPicker: true,
                    currentColor,
                    isSticky,
                    onColorPick: (color: CardColor) => {
                        editor.updateShape({ id: hitShape.id, type: 'card', props: { color } })
                    },
                })
            } else {
                // 白板空白處右鍵
                const px = canvasPoint.x
                const py = canvasPoint.y
                const customs = customTemplatesRef.current

                // 建立內建模板 submenu items
                const templateSubmenu: MenuItem[] = [
                    {
                        icon: 'blankCard',
                        label: '空白文字卡片',
                        action: () => createTextCard(px, py),
                    },
                ]

                for (const t of BUILTIN_TEMPLATES) {
                    const tmplContent = t.content
                    const tmplW = t.w
                    const tmplH = t.h
                    templateSubmenu.push({
                        icon: t.icon,
                        label: t.name,
                        action: () => {
                            createTextCardWithContent(px, py, tmplContent, tmplW, tmplH)
                        },
                    })
                }

                // 自訂模板
                if (customs.length > 0) {
                    customs.forEach((t, i) => {
                        const tmplContent = t.content
                        templateSubmenu.push({
                            icon: 'star',
                            label: t.name,
                            divider: i === 0,
                            action: () => createTextCardWithContent(px, py, tmplContent),
                        })
                    })

                    // 刪除自訂模板
                    customs.forEach((t, i) => {
                        const tmplId = t.id
                        const tmplName = t.name
                        templateSubmenu.push({
                            icon: 'trash',
                            label: `刪除「${tmplName}」`,
                            divider: i === 0,
                            danger: true,
                            action: async () => {
                                try {
                                    await db.table('templates').delete(tmplId)
                                    await refreshTemplates()
                                } catch (err) {
                                    console.error('[Template] 刪除失敗', err)
                                }
                            },
                        })
                    })
                }

                // 便利貼六色是 MenuItem.iconColor 的正當用途：顏色本身就是選項的內容。
                // 用 darkBg（飽和版）而非 bg（淺色貼紙底）—— 線性圖示只有筆畫，
                // 拿 #FEF08A 這種淺黃畫線在面板上幾乎看不見。
                const stickySubmenu: MenuItem[] = STICKY_COLOR_LIST.map(color => ({
                    icon: 'cardSticky',
                    iconColor: STICKY_COLORS[color].icon ?? STICKY_COLORS[color].darkBg,
                    label: STICKY_COLORS[color].label,
                    action: () => createStickyCard?.(color, px, py),
                }))

                const tableSubmenu: MenuItem[] = [2, 3, 4].map(cols => ({
                    icon: 'cardTable' as IconName,
                    label: `${cols} 欄`,
                    action: () => createTableCard?.(cols, px, py),
                }))

                setMenu({
                    x: e.clientX, y: e.clientY,
                    items: [
                        // 「新增 X 卡片」一律用 CARD_TYPE_ICON 的同一顆圖示，
                        // 這樣右鍵選單、卡片庫、搜尋結果講到同一種卡時長得一樣。
                        { icon: 'cardText', label: '新增文字卡片', action: () => createTextCard(px, py) },
                        { icon: 'cardTodo', label: '新增待辦清單', action: () => createTodoCard(px, py) },
                        { icon: 'cardLink', label: '新增連結卡片', action: () => createLinkCard(px, py) },
                        { icon: 'cardImage', label: '新增圖片卡片', action: () => openImageInput() },
                        { icon: 'cardHeading', label: '新增標題卡片', action: () => createHeadingCard?.(px, py) },
                        {
                            icon: 'cardSticky',
                            label: '新增便利貼',
                            action: () => createStickyCard?.('yellow', px, py),
                            submenu: stickySubmenu,
                        },
                        {
                            icon: 'cardTable',
                            label: '新增表格',
                            action: () => createTableCard?.(3, px, py),
                            submenu: tableSubmenu,
                        },
                        { icon: 'cardColor', label: '新增顏色樣本', action: () => createColorCard?.(px, py) },
                        ...(createFileCard && canAttachFile() ? [{ icon: 'cardFile' as IconName, label: '上傳檔案', action: () => createFileCard(px, py) }] : []),
                        {
                            icon: 'template',
                            label: '從模板新增',
                            divider: true,
                            action: () => {},
                            submenu: templateSubmenu,
                        },
                    ],
                })
            }
        }

        window.addEventListener('contextmenu', handleContextMenu, { capture: true })
        return () => window.removeEventListener('contextmenu', handleContextMenu, { capture: true })
    }, [editor, createTextCard, createTodoCard, createLinkCard, createHeadingCard, createStickyCard, createTableCard, createColorCard, createFileCard, openImageInput, createTextCardWithContent, isInboxBoard, onMoveCard, refreshTemplates, boardId, boardName, onBeforeDeleteCard, onCardTrashed])

    const closeMenu = () => setMenu(null)

    const menuElement = (
        <>
            {menu && (
                <ContextMenuUI
                    x={menu.x} y={menu.y} items={menu.items}
                    onClose={closeMenu}
                    showColorPicker={menu.showColorPicker}
                    onColorPick={menu.onColorPick}
                    currentColor={menu.currentColor}
                    isSticky={menu.isSticky}
                />
            )}
            {saveTemplateState && (
                <SaveTemplateModal
                    defaultName={saveTemplateState.defaultName}
                    cardContent={saveTemplateState.cardContent}
                    onConfirm={handleSaveTemplate}
                    onClose={() => setSaveTemplateState(null)}
                />
            )}
            {batchTagState && editor && (
                <BatchAddTagModal
                    count={batchTagState.ids.length}
                    onConfirm={(tag) => {
                        addBatchTag(editor, batchTagState.ids, tag)
                        setBatchTagState(null)
                    }}
                    onClose={() => setBatchTagState(null)}
                />
            )}
        </>
    )

    return { menuElement }
}
