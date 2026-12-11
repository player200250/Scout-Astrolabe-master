import React, { useCallback, useContext, useEffect, useRef, useState, useMemo } from 'react'
import { useEditor, getSnapshot, loadSnapshot, exportToBlob, createShapeId } from 'tldraw'
import type { TLEditorSnapshot, TLShapeId } from 'tldraw'
import { jsPDF } from 'jspdf'
import { db } from '../db'
import type { BoardRecord } from '../db'
import TldrawToolPanel, { type CardCreators } from './TldrawToolPanel'
import { useContextMenu } from '../hooks/useContextMenu'
import { useHotkeys } from '../hooks/useHotkeys'
import { getISOWeekKey, getWeekRange } from '../utils/weeklyReviewUtils'
import { exportJSON, importJSON } from '../utils/boardExport'
import { exportBoardToMarkdown, exportSelectedToMarkdown } from '../utils/exportMarkdown'
import { looksLikeMarkdown, markdownTitle, markdownToHtml } from '../utils/markdownImport'
import type { TLCardShape, StickyColor, TableRow } from './card-shape/type/CardShape'
import { getEmbedData, fetchLinkMeta } from './card-shape/utils/embedUtils'
import { selectAndCopyFile } from '../platform/fileStore'
import { saveCardToTrash, getCardPreview } from '../utils/trashUtils'
import { sanitizeSnapshot, sanitizeCardProps } from '../utils/snapshot'
import type { SnapshotShapeProps } from '../utils/snapshot'
import { useBoardAutosave } from '../hooks/useBoardAutosave'
import { JUMP_DELAY_MS, Z_TOOL_SUBMENU, THUMBNAIL_SHAPE_LIMIT, THUMBNAIL_MIN_INTERVAL_MS } from '../constants'
import { emitAppEvent, onAppEvent } from '../utils/appEvents'
import { resolveLinkTarget } from '../utils/cardLinks'
import { reviewTargetFor } from '../utils/journalCards'
import { useCardActivityStamps } from '../hooks/useCardActivityStamps'
import { BacklinksContext } from '../hooks/useBacklinks'
import { exportBtnStyle } from '../utils/whiteboardUtils'
import { EXAMPLE_CARDS, EXAMPLE_SEED_FLAG } from '../utils/exampleBoard'
import * as imageStore from '../platform/imageStore'
import { T } from '../theme/tokens'
import { showToast } from '../utils/toast'
import { isStaged } from '../utils/staging'
import { guardStagedSelection } from '../utils/stagingEditor'
import { loadBoardSnapshot } from '../utils/loadBoardSnapshot'
import { StagingPanel } from './StagingPanel'
import { STAGING_WIDTH, STAGING_COLLAPSED_WIDTH, STAGING_COLLAPSED_KEY } from '../utils/staging'

function isCardShape(s: { type: string }): s is TLCardShape {
    return s.type === 'card'
}

async function compressImage(dataUrl: string): Promise<string> {
    return new Promise(resolve => {
        let settled = false
        const done = (result: string) => { if (!settled) { settled = true; resolve(result) } }
        setTimeout(() => done(dataUrl), 5000)
        const img = new Image()
        img.onload = () => {
            const MAX = 1200
            let { width, height } = img
            if (width > MAX || height > MAX) {
                if (width > height) { height = Math.round(height * MAX / width); width = MAX }
                else { width = Math.round(width * MAX / height); height = MAX }
            }
            const canvas = document.createElement('canvas')
            canvas.width = width; canvas.height = height
            const ctx = canvas.getContext('2d')!
            ctx.drawImage(img, 0, 0, width, height)
            // Preserve transparency for PNG; convert to JPEG otherwise
            if (dataUrl.startsWith('data:image/png')) {
                const px = ctx.getImageData(0, 0, width, height).data
                for (let i = 3; i < px.length; i += 4) {
                    if (px[i] < 255) { done(canvas.toDataURL('image/png')); return }
                }
            }
            done(canvas.toDataURL('image/jpeg', 0.8))
        }
        img.onerror = () => done(dataUrl)
        img.src = dataUrl
    })
}

interface WhiteboardToolsProps {
    board: BoardRecord
    boards: BoardRecord[]
    /** boardId 一定要帶：卸載補存時 App 的 activeBoardId 已經是下一塊板 */
    onSaveBoard: (snapshot: TLEditorSnapshot, thumbnail: string | null | undefined, boardId: string) => void
    jumpRef: React.MutableRefObject<((shapeId: string, x: number, y: number) => void) | null>
    onOpenSearch: () => void
    onOpenHotkey: () => void
    onOpenQuickSwitcher?: () => void
    onCreateBoard: (name: string) => BoardRecord
    onSwitchBoard: (id: string) => void
    isInboxBoard: boolean
    onMoveCard: (shapeIds: string[]) => void
    onCardTrashed?: () => void
    recentlyTrashedShapeIds: React.MutableRefObject<Set<string>>
}

export function WhiteboardTools({ board, boards, onSaveBoard, jumpRef, onOpenSearch, onOpenHotkey, onOpenQuickSwitcher, onCreateBoard, onSwitchBoard, isInboxBoard, onMoveCard,  onCardTrashed, recentlyTrashedShapeIds }: WhiteboardToolsProps) {
    const editor = useEditor()
    useCardActivityStamps(editor)
    const { cardIndex } = useContext(BacklinksContext)
    const initialized = useRef(false)
    const imageInputRef = useRef<HTMLInputElement>(null)
    const jsonInputRef = useRef<HTMLInputElement>(null)

    // 沒給座標（快捷鍵／工具列新增）⇒ 放在畫面正中央。以前不給 x/y，tldraw 放到頁面原點，
    // 白板一空就落在左上角、被左側工具列蓋住（v1.8.4 驗收觀察）。
    const centerPos = useCallback((w: number, h: number, x?: number, y?: number) => {
        if (x !== undefined && y !== undefined) return { x, y }
        const c = editor.screenToPage(editor.getViewportScreenCenter())
        return { x: c.x - w / 2, y: c.y - h / 2 }
    }, [editor])

    const createTextCard = useCallback((x?: number, y?: number) => {
        editor.createShape({ type: 'card', ...centerPos(280, 320, x, y), props: { type: 'text', text: '', image: null, todos: [], url: '', state: 'idle', w: 280, h: 320 } })
    }, [editor, centerPos])

    // C4：Markdown → 文字卡。轉換是純函式（utils/markdownImport），這裡只負責放位置。
    // 卡片開大一點（400×400）——匯入的通常是整篇文件，用文字卡預設的 280×320 會一進來就被截掉。
    const createMarkdownCard = useCallback((md: string, pos?: { x: number; y: number }) => {
        const vp = editor.getViewportPageBounds()
        const x = pos?.x ?? vp.x + vp.w / 2 - 200
        const y = pos?.y ?? vp.y + vp.h / 2 - 200
        editor.createShape({
            type: 'card', x, y,
            props: {
                type: 'text', text: markdownToHtml(md), image: null, todos: [], url: '',
                linkEmbedUrl: null, state: 'idle', color: 'none',
                cardStatus: 'none', priority: 'none', tags: [], w: 400, h: 400,
            },
        })
    }, [editor])

    const createTodoCard = useCallback((x?: number, y?: number) => {
        editor.createShape({ type: 'card', ...centerPos(280, 320, x, y), props: { type: 'todo', text: '', image: null, todos: [{ id: `todo_${Date.now()}`, text: '新任務', checked: false }], url: null, state: 'idle', w: 280, h: 320 } })
    }, [editor, centerPos])

    const createLinkCard = useCallback((x?: number, y?: number) => {
        editor.createShape({ type: 'card', ...centerPos(280, 200, x, y), props: { type: 'link', text: '', image: null, todos: [], url: 'https://example.com', linkEmbedUrl: null, state: 'idle', color: 'none', cardStatus: 'none', priority: 'none', tags: [], w: 280, h: 200 } })
    }, [editor, centerPos])

    // image 卡改存實體檔：壓縮後的 data URL 交給 imageStore 存檔，snapshot 只留 storedName；
    // 無 electronAPI（未來 PWA）或存檔失敗時 fallback 存舊 base64（含遠端 URL）。（TD-IMG）
    const createImageShape = useCallback(async (
        dataUrl: string,
        opts: { x?: number; y?: number; w?: number; h?: number } = {}
    ) => {
        const { x, y, w = 280, h = 200 } = opts
        const storedName = await imageStore.saveImage(dataUrl)
        editor.createShape({
            type: 'card', ...centerPos(w, h, x, y),
            props: storedName
                ? { type: 'image', text: '', image: null, storedName, todos: [], url: '', state: 'idle', w, h }
                : { type: 'image', text: '', image: dataUrl, todos: [], url: '', state: 'idle', w, h },
        })
    }, [editor, centerPos])

    const createImageCard = useCallback((imgBase64: string) => {
        void createImageShape(imgBase64)
    }, [createImageShape])

    const createHeadingCard = useCallback((x?: number, y?: number) => {
        const center = editor.getViewportScreenCenter()
        const pageCenter = editor.screenToPage(center)
        editor.createShape({ type: 'card', x: x ?? pageCenter.x - 160, y: y ?? pageCenter.y - 30, props: { type: 'heading', text: '標題', image: null, todos: [], url: '', linkEmbedUrl: null, state: 'idle', color: 'none', cardStatus: 'none', priority: 'none', tags: [], w: 320, h: 60 } })
    }, [editor])

    const createStickyCard = useCallback((color: StickyColor = 'yellow', x?: number, y?: number) => {
        const center = editor.getViewportScreenCenter()
        const pageCenter = editor.screenToPage(center)
        editor.createShape({ type: 'card', x: x ?? pageCenter.x - 100, y: y ?? pageCenter.y - 100, props: { type: 'sticky', text: '', image: null, todos: [], url: '', linkEmbedUrl: null, state: 'idle', color, cardStatus: 'none', priority: 'none', tags: [], w: 200, h: 200 } })
    }, [editor])

    const createFileCard = useCallback(async (x?: number, y?: number) => {
        const result = await selectAndCopyFile()
        if (!result) return
        const center = editor.getViewportScreenCenter()
        const pageCenter = editor.screenToPage(center)
        editor.createShape({
            type: 'card',
            x: x ?? pageCenter.x - 80,
            y: y ?? pageCenter.y - 90,
            props: {
                type: 'file', text: '', image: null, todos: [], url: '', linkEmbedUrl: null,
                state: 'idle', color: 'none', cardStatus: 'none', priority: 'none', tags: [],
                w: 160, h: 180,
                storedName: result.storedName,
                originalName: result.originalName,
                fileSize: result.size,
                fileExt: result.ext,
            },
        })
    }, [editor])

    const createColorCard = useCallback((x?: number, y?: number) => {
        const center = editor.getViewportScreenCenter()
        const pageCenter = editor.screenToPage(center)
        const ts = Date.now()
        editor.createShape({
            type: 'card',
            x: x ?? pageCenter.x - 140,
            y: y ?? pageCenter.y - 100,
            props: {
                type: 'color', text: '', image: null, todos: [], url: '', linkEmbedUrl: null,
                state: 'idle', color: 'none', cardStatus: 'none', priority: 'none', tags: [],
                w: 280, h: 200,
                swatches: [{ id: `sw_${ts}`, hex: '#3B82F6', name: '' }],
            },
        })
    }, [editor])

    const createTableCard = useCallback((cols: number = 3, x?: number, y?: number) => {
        const center = editor.getViewportScreenCenter()
        const pageCenter = editor.screenToPage(center)
        const ts = Date.now()
        const colNames = Array.from({ length: cols }, (_, i) => `欄位 ${i + 1}`)
        const headerRow: TableRow = {
            id: `row_${ts}_0`,
            cells: colNames.map((name, i) => ({ id: `cell_${ts}_0_${i}`, content: name })),
        }
        const dataRows: TableRow[] = Array.from({ length: 3 }, (_, r) => ({
            id: `row_${ts}_${r + 1}`,
            cells: Array.from({ length: cols }, (_, c) => ({ id: `cell_${ts}_${r + 1}_${c}`, content: '' })),
        }))
        const tableData = [headerRow, ...dataRows]
        const h = 40 + 3 * 36 + 32  // header + 3 data rows + footer = 180
        editor.createShape({
            type: 'card',
            x: x ?? pageCenter.x - 200,
            y: y ?? pageCenter.y - 90,
            props: {
                type: 'table', text: '', image: null, todos: [], url: '', linkEmbedUrl: null,
                state: 'idle', color: 'none', cardStatus: 'none', priority: 'none', tags: [],
                w: 400, h,
                tableCols: cols,
                tableData,
            },
        })
    }, [editor])

    const createBoardCard = useCallback((x?: number, y?: number) => {
        // 父子白板已收掉（2026-10-02）：建的是一般白板，這張白板卡就是通往它的路
        const newBoard = onCreateBoard(`新白板 ${boards.length + 1}`)
        editor.createShape({
            type: 'card', x, y,
            props: { type: 'board', text: newBoard.name, image: null, todos: [], url: '', linkEmbedUrl: null, linkedBoardId: newBoard.id, state: 'idle', color: 'none', w: 280, h: 320 }
        })
    }, [editor, onCreateBoard, boards.length])

    const createColumnCard = useCallback((x?: number, y?: number) => {
        const center = editor.getViewportScreenCenter()
        const pageCenter = editor.screenToPage(center)
        editor.createShape({ type: 'frame', x: x ?? pageCenter.x - 160, y: y ?? pageCenter.y - 240, props: { w: 320, h: 480, name: '欄位' } })
    }, [editor])

    const createTextCardWithContent = useCallback((x: number, y: number, content: string, w = 280, h = 320) => {
        editor.createShape({ type: 'card', x, y, props: { type: 'text', text: content, image: null, todos: [], url: '', state: 'idle', color: 'none', cardStatus: 'none', priority: 'none', tags: [], w, h } })
    }, [editor])

    const openImageInput = useCallback(() => imageInputRef.current?.click(), [])

    const cardCreators: CardCreators = useMemo(() => ({
        createTextCard: () => createTextCard(),
        createImageCard,
        createTodoCard: () => createTodoCard(),
        createLinkCard: () => createLinkCard(),
        createBoardCard: () => createBoardCard(),
        createColumnCard: () => createColumnCard(),
        createHeadingCard: () => createHeadingCard(),
        createStickyCard: () => createStickyCard('yellow'),
        createTableCard: (cols: number) => createTableCard(cols),
        createColorCard: () => createColorCard(),
        createFileCard: () => createFileCard(),
        openImageInput,
    }), [createTextCard, createImageCard, createTodoCard, createLinkCard, createBoardCard, createColumnCard, createHeadingCard, createStickyCard, createTableCard, createColorCard, createFileCard, openImageInput])

    useEffect(() => {
        return onAppEvent('board-card-enter', ({ linkedBoardId }) => {
            if (linkedBoardId) onSwitchBoard(linkedBoardId)
        })
    }, [onSwitchBoard])

    useEffect(() => {
        return onAppEvent('cleanup-orphan-board-cards', ({ deletedBoardId }) => {
            const orphans = editor.getCurrentPageShapes()
                .filter(isCardShape)
                .filter(s => s.props.type === 'board' && s.props.linkedBoardId === deletedBoardId)
                .map(s => s.id)
            if (orphans.length > 0) editor.deleteShapes(orphans)
        })
    }, [editor])

    useEffect(() => {
        return onAppEvent('jump-to-card', ({ boardId, shapeId, x, y, targetName }) => {
            let toBoardId = boardId
            let toShapeId = shapeId
            let toX = x
            let toY = y

            if (targetName) {
                // B-LINK：白板優先、再卡片。此前只比對白板就 return，
                // 導致 [[卡片名]] 點下去完全沒反應（靜默失敗）。
                const hit = resolveLinkTarget(targetName, boards, cardIndex)
                if (!hit) return
                if (hit.kind === 'board') {
                    const review = reviewTargetFor(boards, hit.boardId)
                    if (review) emitAppEvent('open-review-center', review)
                    else onSwitchBoard(hit.boardId)
                    return
                }
                toBoardId = hit.target.boardId
                toShapeId = hit.target.shapeId
                toX = hit.target.x
                toY = hit.target.y
            }

            if (!toShapeId) return

            // RC17：目的地在日誌板（隱藏的倉庫）⇒ 改開復盤中心那一天，由 App 接手
            const review = reviewTargetFor(boards, toBoardId, toShapeId)
            if (review) { emitAppEvent('open-review-center', review); return }

            if (!toBoardId || toBoardId === board.id) {
                jumpRef.current?.(toShapeId, toX ?? 0, toY ?? 0)
            } else {
                onSwitchBoard(toBoardId)
                setTimeout(() => jumpRef.current?.(toShapeId, toX ?? 0, toY ?? 0), JUMP_DELAY_MS)
            }
        })
    }, [boards, cardIndex, board.id, onSwitchBoard, jumpRef])

    // 包成 useCallback 才能讓 useContextMenu 的 effect 把它放進依賴而不會每次 render 重掛。
    const handleBeforeDeleteCard = useCallback((shapeId: string) => {
        recentlyTrashedShapeIds.current.add(shapeId)
    }, [recentlyTrashedShapeIds])

    const { menuElement } = useContextMenu({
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
        boardId: board.id,
        boardName: board.name,
        onCardTrashed,
        onBeforeDeleteCard: handleBeforeDeleteCard,
    })

    useEffect(() => {
        return onAppEvent('delete-shape-from-editor', ({ shapeId, boardId, clearHistory }) => {
            if (boardId && boardId !== board.id) return
            if (!editor) return
            editor.deleteShapes([shapeId as TLShapeId])
            // 卡已經搬到別塊板：留著復原紀錄的話 Ctrl+Z 會把它叫回來，兩塊板各一份
            if (clearHistory) editor.clearHistory()
        })
    }, [editor, board.id])

    // 卡片送進本板的暫存區（本板正開著）：即時建出來，暫存區面板就會列出它們
    useEffect(() => {
        return onAppEvent('add-staged-shapes-to-editor', ({ boardId, shapes, clearHistory }) => {
            if (boardId !== board.id) return
            const fresh = (shapes as { id: string }[]).filter(s => !editor.getShape(s.id as TLShapeId))
            if (fresh.length) editor.createShapes(fresh as Parameters<typeof editor.createShapes>[0])
            // 來源板已經刪掉了：Ctrl+Z 撤掉這次建立的話，卡兩邊都沒有
            if (clearHistory) editor.clearHistory()
        })
    }, [editor, board.id])

    // 暫存卡在畫布上看不到，也不能被選到——tldraw 的全選（Ctrl+A）會把隱藏的 shape 一起選進去，
    // 接著按 Delete 就把暫存卡刪了。任何選取變動都先把暫存卡濾掉。
    useEffect(() => guardStagedSelection(editor), [editor])

    // 暫存區面板：收件匣不顯示（收件匣維持原樣）；收合狀態跨白板共用、存 localStorage
    const showStaging = !isInboxBoard
    const [stagingCollapsed, setStagingCollapsed] = useState(() => {
        try { return localStorage.getItem(STAGING_COLLAPSED_KEY) === '1' } catch { return false }
    })
    const toggleStaging = useCallback(() => {
        setStagingCollapsed(c => {
            try { localStorage.setItem(STAGING_COLLAPSED_KEY, c ? '0' : '1') } catch { /* 不可用就只記在記憶體 */ }
            return !c
        })
    }, [])
    const stagingWidth = !showStaging ? 0 : stagingCollapsed ? STAGING_COLLAPSED_WIDTH : STAGING_WIDTH

    // Inbox Triage 在編輯器外改了卡片屬性；若該卡就在本板，同步套用避免 editor 用舊值覆寫回 DB
    useEffect(() => {
        return onAppEvent('update-shape-props-in-editor', ({ shapeId, props }) => {
            if (!editor) return
            const shape = editor.getShape(shapeId as TLShapeId)
            if (!shape) return
            editor.updateShape({ id: shape.id, type: shape.type, props })
        })
    }, [editor])

    // When a shape is permanently deleted from trash, clear undo history so Ctrl+Z cannot restore it
    useEffect(() => {
        return onAppEvent('permanent-delete-shape', ({ shapeId, boardId }) => {
            if (boardId !== board.id) return
            recentlyTrashedShapeIds.current.delete(shapeId)
            editor.clearHistory()
        })
    }, [editor, board.id, recentlyTrashedShapeIds])

    // When Ctrl+Z restores a trashed shape, remove it from the trash DB
    useEffect(() => {
        if (!editor) return
        const cleanup = editor.store.listen(async (change) => {
            for (const [id, record] of Object.entries(change.changes.added)) {
                if (
                    (record as { typeName?: string }).typeName === 'shape' &&
                    recentlyTrashedShapeIds.current.has(id)
                ) {
                    recentlyTrashedShapeIds.current.delete(id)
                    try {
                        await db.table('deletedCards').where('shapeId').equals(id).delete()
                        emitAppEvent('trash-count-changed')
                    } catch (err) {
                        console.error('[Trash] undo sync failed', err)
                    }
                }
            }
        }, { scope: 'document' })
        return cleanup
    }, [editor, recentlyTrashedShapeIds])

    // Restore a card from trash back into this board's editor
    useEffect(() => {
        return onAppEvent('restore-deleted-card', ({ boardId: targetBoardId, shapeData, clearHistory }) => {
            if (targetBoardId !== board.id) return
            if (!shapeData || typeof shapeData !== 'object') return
            try {
                editor.createShape(shapeData as Parameters<typeof editor.createShape>[0])
                if (clearHistory) editor.clearHistory()
            } catch {
                // shape may have changed format; skip silently
            }
        })
    }, [editor, board.id])

    useEffect(() => {
        return onAppEvent('quick-capture-card', ({ text, x, y, shapeId, boardId, h, kind }) => {
            // 指定了白板就只認那塊（MCP 建待辦卡到任一板）；沒指定＝收件匣
            if (boardId ? boardId !== board.id : !isInboxBoard) return
            editor.createShape({
                id: shapeId as TLShapeId,
                type: 'card', x, y,
                props: {
                    type: 'text', text, todos: [],
                    ...kind,
                    image: null, url: '',
                    linkEmbedUrl: null, journalDate: null,
                    state: 'idle', color: 'none', w: 280, h: h ?? (kind?.type === 'todo' ? 120 : 320),
                    cardStatus: 'none', priority: 'none', tags: [],
                },
            })
        })
    }, [editor, isInboxBoard, board.id])

    useHotkeys(editor, {
        createTextCard: () => createTextCard(),
        createTodoCard: () => createTodoCard(),
        createLinkCard: () => createLinkCard(),
        createStickyCard: () => createStickyCard('yellow'),
        createHeadingCard: () => createHeadingCard(),
        createTableCard: () => createTableCard(),
        openImageInput,
        openSearch: onOpenSearch,
        openHotkeyPanel: onOpenHotkey,
        openQuickSwitcher: onOpenQuickSwitcher,
        onDeleteShapes: (ids) => {
            const shapes = ids
                .map(id => editor.getShape(id as TLShapeId))
                .filter((s): s is NonNullable<typeof s> => !!s)
            for (const s of shapes) {
                if (s.type === 'card') {
                    const card = s as unknown as TLCardShape
                    recentlyTrashedShapeIds.current.add(s.id)
                    const sanitizedShape = { ...s, props: sanitizeCardProps(card.props as unknown as SnapshotShapeProps) }
                    saveCardToTrash(
                        s.id,
                        sanitizedShape,
                        board.id,
                        board.name,
                        card.props.type,
                        getCardPreview(card as unknown as { props: Record<string, unknown> }),
                    ).then(() => onCardTrashed?.())
                }
            }
            editor.deleteShapes(ids as TLShapeId[])
        },
    })

    useEffect(() => {
        const handlePaste = async (e: ClipboardEvent) => {
            // Yield to tldraw when a shape (link/todo/heading input) or native editable is focused
            if (editor.getEditingShapeId() !== null) return
            const target = e.target as HTMLElement
            if (target.tagName === 'TEXTAREA') return
            if (target.isContentEditable) return
            if (target.tagName === 'INPUT') return // let input's own onPaste handler take over

            const data = e.clipboardData
            if (!data) return

            // 1. Direct image file ─────────────────────────────────────────────
            const imageItem = Array.from(data.items).find(i => i.type.startsWith('image/'))
            if (imageItem) {
                e.preventDefault()
                e.stopPropagation()
                const file = imageItem.getAsFile()
                if (file) {
                    const reader = new FileReader()
                    reader.onload = async () => {
                        const compressed = await compressImage(reader.result as string)
                        const vp = editor.getViewportPageBounds()
                        await createImageShape(compressed, { x: vp.x + vp.w / 2 - 140, y: vp.y + vp.h / 2 - 100 })
                    }
                    reader.readAsDataURL(file)
                }
                return
            }

            // 2. HTML containing an <img> src (e.g. image copied from browser) ─
            const htmlText = data.getData('text/html')
            if (htmlText) {
                const match = htmlText.match(/<img[^>]+src=["']([^"']+)["']/)
                if (match) {
                    e.preventDefault()
                    e.stopPropagation()
                    const imgUrl = match[1]
                    try {
                        const res = await fetch(imgUrl)
                        const blob = await res.blob()
                        const reader = new FileReader()
                        reader.onload = async () => {
                            const compressed = await compressImage(reader.result as string)
                            const vp = editor.getViewportPageBounds()
                            await createImageShape(compressed, { x: vp.x + vp.w / 2 - 140, y: vp.y + vp.h / 2 - 100 })
                        }
                        reader.readAsDataURL(blob)
                    } catch {
                        const vp = editor.getViewportPageBounds()
                        // 抓取遠端圖失敗：fallback 存遠端 URL 於 image 欄（imageStore 對非 data URL 回 null）
                        await createImageShape(imgUrl, { x: vp.x + vp.w / 2 - 140, y: vp.y + vp.h / 2 - 100 })
                    }
                    return
                }
            }

            // 3. Plain-text URL ─────────────────────────────────────────────────
            // Use synchronous getData() so stopPropagation runs before any await
            const rawText = data.getData('text/plain').trim()
            if (!rawText) return

            // 3a. Markdown（C4）────────────────────────────────────────────────
            // 先問再攔：貼上純文字原本是 tldraw 自己處理，不能無條件改掉。
            // confirm 是同步的，所以問完再 preventDefault 仍然來得及擋下預設行為；
            // 使用者說不要就什麼都不做，讓下面的 URL 判斷與 tldraw 照原樣接手。
            if (looksLikeMarkdown(rawText)) {
                const title = markdownTitle(rawText)
                const ok = window.confirm(
                    `偵測到 Markdown${title ? `「${title}」` : ''}，要建立成文字卡片嗎？\n\n取消則照一般文字貼上。`
                )
                if (ok) {
                    e.preventDefault()
                    e.stopPropagation()
                    createMarkdownCard(rawText)
                    showToast('已從 Markdown 建立文字卡片')
                    return
                }
            }
            let isUrl = false
            try { new URL(rawText.startsWith('http') ? rawText : `https://${rawText}`); isUrl = true } catch { /* not a URL */ }
            if (!isUrl) return // plain text → let tldraw handle normally

            e.preventDefault()
            e.stopPropagation()

            const embedData = getEmbedData(rawText)
            const { embedUrl, isEmbeddable } = embedData
            const cardW = isEmbeddable ? 400 : 280
            const cardH = isEmbeddable ? 300 : 200
            const viewport = editor.getViewportPageBounds()
            const x = viewport.x + viewport.w / 2 - 200  // 400寬的一半
            const y = viewport.y + viewport.h / 2 - 150  // 300高的一半
            const shapeId = createShapeId()
            editor.createShape({
                id: shapeId,
                type: 'card',
                x,
                y,
                props: {
                    type: 'link', text: '', image: null, todos: [],
                    url: rawText, linkEmbedUrl: embedUrl,
                    state: 'idle', color: 'none',
                    cardStatus: 'none', priority: 'none', tags: [],
                    w: cardW, h: cardH,
                },
            })
            const meta = await fetchLinkMeta(rawText, embedData)
            const updateProps = {
                ...(meta.title       && { title: meta.title }),
                ...(meta.description && { description: meta.description }),
                ...(meta.thumbnail   && { thumbnail: meta.thumbnail }),
            }
            if (meta.title || meta.description || meta.thumbnail) {
                editor.updateShape<TLCardShape>({ id: shapeId, type: 'card', props: updateProps })
            }
        }
        document.addEventListener('paste', handlePaste, true)
        return () => document.removeEventListener('paste', handlePaste, true)
    }, [editor, createImageCard, createMarkdownCard, createImageShape])

    // C4：拖 .md 檔進白板 → 在放下的位置建文字卡。
    // 走 capture 階段是為了搶在 tldraw 的 drop 處理之前（它會把不認識的檔案當 asset 吞掉）；
    // 只有真的是 .md 才 stopPropagation，其餘（圖片等）原封不動交還 tldraw。
    useEffect(() => {
        const handleDrop = async (e: DragEvent) => {
            const files = Array.from(e.dataTransfer?.files ?? [])
            const mdFiles = files.filter(f => /\.(md|markdown|mdown)$/i.test(f.name))
            if (mdFiles.length === 0) return
            e.preventDefault()
            e.stopPropagation()

            const drop = editor.screenToPage({ x: e.clientX, y: e.clientY })
            let created = 0
            for (const file of mdFiles) {
                try {
                    const md = await file.text()
                    // 多檔時階梯狀錯開，不要疊成一張看不見其他張
                    createMarkdownCard(md, { x: drop.x + created * 32, y: drop.y + created * 32 })
                    created++
                } catch {
                    showToast(`讀取「${file.name}」失敗`)
                }
            }
            if (created > 0) showToast(created === 1 ? '已從 Markdown 建立文字卡片' : `已建立 ${created} 張文字卡片`)
        }
        document.addEventListener('drop', handleDrop, true)
        return () => document.removeEventListener('drop', handleDrop, true)
    }, [editor, createMarkdownCard])

    // 匯出與縮圖都不含暫存卡（它們還沒排上畫布）
    const placedShapeIds = useCallback(
        () => Array.from(editor.getCurrentPageShapeIds()).filter(id => !isStaged(editor.getShape(id))),
        [editor],
    )

    const exportPNG = useCallback(async (selectedOnly: boolean) => {
        const allIds = placedShapeIds()
        const selectedIds = Array.from(editor.getSelectedShapeIds())
        const ids = selectedOnly ? selectedIds : allIds
        if (ids.length === 0) { showToast(selectedOnly ? '請先選取卡片' : '白板沒有卡片'); return }
        const blob = await exportToBlob({ editor, ids, format: 'png', opts: { background: true, scale: 2 } })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url; a.download = `${board.name}.png`; a.click()
        URL.revokeObjectURL(url)
    }, [editor, board.name, placedShapeIds])

    const exportPDF = useCallback(async (selectedOnly: boolean) => {
        const allIds = placedShapeIds()
        const selectedIds = Array.from(editor.getSelectedShapeIds())
        const ids = selectedOnly ? selectedIds : allIds
        if (ids.length === 0) { showToast(selectedOnly ? '請先選取卡片' : '白板沒有卡片'); return }
        const blob = await exportToBlob({ editor, ids, format: 'png', opts: { background: true, scale: 2 } })
        const imgUrl = URL.createObjectURL(blob)
        const img = new Image()
        img.onload = () => {
            const canvas = document.createElement('canvas')
            canvas.width = img.width; canvas.height = img.height
            const ctx = canvas.getContext('2d')!
            ctx.drawImage(img, 0, 0)
            const imgData = canvas.toDataURL('image/png')
            const pdf = new jsPDF({
                orientation: img.width > img.height ? 'landscape' : 'portrait',
                unit: 'px',
                format: [img.width / 2, img.height / 2],
            })
            pdf.addImage(imgData, 'PNG', 0, 0, img.width / 2, img.height / 2)
            pdf.save(`${board.name}.pdf`)
            URL.revokeObjectURL(imgUrl)
        }
        img.src = imgUrl
    }, [editor, board.name, placedShapeIds])

    const exportMarkdown = useCallback((selectedOnly: boolean) => {
        const allShapes = editor.getCurrentPageShapes().filter(s => !isStaged(s))
        if (selectedOnly) {
            const selectedIds = new Set(editor.getSelectedShapeIds())
            exportSelectedToMarkdown(allShapes.filter(s => selectedIds.has(s.id)), board.name)
        } else {
            exportBoardToMarkdown(allShapes, board.name)
        }
    }, [editor, board.name])

    const [showExportMenu, setShowExportMenu] = useState(false)

    useEffect(() => {
        if (!editor || initialized.current) return
        initialized.current = true
        // 載入後清掉復原紀錄：否則剛開板按 Ctrl+Z 會把整塊白板清空（且被自動存檔寫回）
        if (board.snapshot) loadBoardSnapshot(editor, sanitizeSnapshot(board.snapshot))

        setTimeout(() => {
            // 首次啟動範例卡 seed（N7）：只對被 boardDb 標記的那塊、且畫布仍為空時做一次。
            try {
                if (localStorage.getItem(EXAMPLE_SEED_FLAG) === board.id) {
                    localStorage.removeItem(EXAMPLE_SEED_FLAG)
                    if (editor.getCurrentPageShapes().filter(isCardShape).length === 0) {
                        EXAMPLE_CARDS.forEach(c => editor.createShape({ type: 'card', x: c.x, y: c.y, props: c.props }))
                        editor.zoomToFit()
                    }
                }
            } catch { /* localStorage 不可用或 seed 失敗時略過，不影響白板開啟 */ }

            if (board.isJournal) {
                const today = new Date()
                const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
                const weekDay = ['日', '一', '二', '三', '四', '五', '六'][today.getDay()]
                const todayLabel = `${today.getMonth() + 1}/${today.getDate()}（${weekDay}）`
                const alreadyExists = editor.getCurrentPageShapes().filter(isCardShape).some(s => s.props.journalDate === todayStr)
                if (!alreadyExists) {
                    const allShapes = editor.getCurrentPageShapes().filter(isCardShape)
                    const maxX = allShapes.length > 0 ? Math.max(...allShapes.map(s => s.x + s.props.w)) + 40 : 100
                    const journalText = `<h2>${todayLabel}</h2><p><strong>今天做了什麼</strong></p><p></p><p><strong>學到什麼（在哪個白板）</strong></p><p></p><p><strong>計畫/待辦</strong></p><p></p><p><strong>卡住的地方</strong></p><p></p><p><strong>明天先做</strong></p><p></p>`
                    editor.createShape({ type: 'card', x: maxX, y: 100, props: { type: 'journal', text: journalText, image: null, todos: [], url: '', linkEmbedUrl: null, journalDate: todayStr, state: 'idle', color: 'yellow', w: 280, h: 380 } })
                    editor.createShape({ type: 'card', x: maxX + 320, y: 100, props: { type: 'todo', text: `${todayLabel} 計畫`, image: null, todos: [{ id: `todo_${Date.now()}`, text: '今日任務', checked: false }], url: null, linkEmbedUrl: null, journalDate: todayStr, state: 'idle', color: 'blue', w: 280, h: 320 } })
                }

                const weekKey = getISOWeekKey(today)
                const weeklyExists = editor.getCurrentPageShapes().filter(isCardShape).some(s => s.props.journalDate === weekKey)
                if (!weeklyExists) {
                    const { start: weekStart, end: weekEnd, weekNum } = getWeekRange(today)
                    const allShapesNow = editor.getCurrentPageShapes()
                    const minX = allShapesNow.length > 0
                        ? Math.min(...allShapesNow.map(s => s.x)) - 360
                        : 100
                    const sLabel = `${weekStart.getMonth() + 1}/${weekStart.getDate()}`
                    const eLabel = `${weekEnd.getMonth() + 1}/${weekEnd.getDate()}`
                    const weeklyText = `<h2>第 ${weekNum} 週回顧（${sLabel} - ${eLabel}）</h2><p><strong>這週完成了什麼</strong></p><p></p><p><strong>這週學到什麼</strong></p><p></p><p><strong>卡住的地方 &amp; 解法</strong></p><p></p><p><strong>下週目標（3 件事）</strong></p><p></p><p><strong>需要跟進的白板</strong></p><p></p>`
                    editor.createShape({
                        type: 'card',
                        x: minX,
                        y: 100,
                        props: {
                            type: 'journal',
                            text: weeklyText,
                            image: null, todos: [], url: '', linkEmbedUrl: null,
                            journalDate: weekKey,
                            state: 'idle',
                            color: 'purple',
                            w: 280, h: 380,
                        },
                    })
                }
            }
        }, 300)
        // 這段由 `initialized` ref 守成「每次掛載只跑一次」（載入 snapshot、seed 範例卡、
        // 補今日/本週日記卡），刻意只讀掛載當下的 `boards`。
        // 放進依賴不會有任何效果——重跑會立刻被 initialized 擋掉——只會讓人誤以為它會跟著更新。
    }, [editor, board])

    useEffect(() => {
        jumpRef.current = (shapeId: string, x: number, y: number) => {
            try {
                const shape = editor.getShape(shapeId as TLShapeId)
                if (shape) { editor.select(shapeId as TLShapeId); editor.zoomToSelection({ animation: { duration: 300 } }) }
                else { editor.setCamera({ x: -x + window.innerWidth / 2, y: -y + window.innerHeight / 2, z: 1 }, { animation: { duration: 300 } }) }
            } catch {
                editor.setCamera({ x: -x + window.innerWidth / 2, y: -y + window.innerHeight / 2, z: 1 }, { animation: { duration: 300 } })
            }
        }
        return () => { jumpRef.current = null }
    }, [editor, jumpRef])

    const generateThumbnail = useCallback(async (): Promise<string | null> => {
        try {
            const shapeIds = placedShapeIds()
            if (shapeIds.length === 0) return null
            const blob = await exportToBlob({ editor, ids: shapeIds, format: 'png', opts: { background: true, scale: 0.15 } })
            return await new Promise<string | null>(resolve => {
                const reader = new FileReader()
                reader.onload = () => resolve(reader.result as string)
                reader.onerror = () => resolve(null)
                reader.readAsDataURL(blob)
            })
        } catch { return null }
    }, [placedShapeIds])

    // 縮圖很貴（exportToBlob 把整板所有 shape 渲染成 PNG），不應跟著每次編輯跑。
    // 大板直接跳過（避免凍結/白屏），小板最多每 THUMBNAIL_MIN_INTERVAL_MS 產一次。
    // 存 snapshot（資料安全）照舊每 500ms；thumbnail 回 undefined＝保留現有。
    const lastThumbnailAtRef = useRef(0)
    const getAutosaveThumbnail = useCallback(async (): Promise<string | null | undefined> => {
        const shapeCount = editor.getCurrentPageShapeIds().size
        if (shapeCount > THUMBNAIL_SHAPE_LIMIT ||
            Date.now() - lastThumbnailAtRef.current <= THUMBNAIL_MIN_INTERVAL_MS) return undefined
        const thumbnail = await generateThumbnail()
        lastThumbnailAtRef.current = Date.now()
        return thumbnail
    }, [editor, generateThumbnail])

    // debounce、切板（卸載）時補存、還原備份前先補存——生命週期都在 useBoardAutosave（P0 修復 2）
    useBoardAutosave({
        store: editor?.store,
        boardId: board.id,
        getSnapshot: () => getSnapshot(editor.store) as TLEditorSnapshot,
        onSave: onSaveBoard,
        getThumbnail: getAutosaveThumbnail,
    })

    return (
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
            {showStaging && <StagingPanel collapsed={stagingCollapsed} onToggle={toggleStaging} />}
            <TldrawToolPanel {...cardCreators} leftInset={stagingWidth} />
            {/* ux-audit C2：原本三顆按鈕（匯出 JSON／匯入 JSON／匯出圖片 ▾）橫佔約 280px，
                還會被任務中心的右側抽屜蓋掉一半。收成單一入口，選單內分成
                「匯出成檔案」與「白板資料」兩組——JSON 是整塊白板的搬移/備份，
                與匯出成圖片/文件是不同意圖，混在同一串會讓人誤選。 */}
            <div style={{ position: 'absolute', top: 10, right: 10, display: 'flex', gap: 6, pointerEvents: 'auto', zIndex: 100 }}>
                <div style={{ position: 'relative' }}>
                    <button
                        onClick={() => setShowExportMenu(v => !v)}
                        style={{ ...exportBtnStyle, display: 'flex', alignItems: 'center', gap: 4 }}
                        onMouseEnter={e => (e.currentTarget.style.background = T.bgHover)}
                        onMouseLeave={e => (e.currentTarget.style.background = T.bgOverlay)}
                    >匯出／匯入 ▾</button>
                    {showExportMenu && (
                        <div style={{
                            position: 'absolute', top: '110%', right: 0, borderRadius: 10, padding: '4px 0',
                            background: T.bgPanel,
                            boxShadow: `${T.shadowLg}, 0 0 0 1px ${T.ringSubtle}`,
                            minWidth: 200, zIndex: Z_TOOL_SUBMENU, whiteSpace: 'nowrap',
                        }} onMouseLeave={() => setShowExportMenu(false)}>
                            {[
                                {
                                    group: '匯出成檔案',
                                    items: [
                                        { label: '🖼️ 整個白板 → PNG', fn: () => exportPNG(false) },
                                        { label: '🖼️ 選取卡片 → PNG', fn: () => exportPNG(true) },
                                        { label: '📄 整個白板 → PDF', fn: () => exportPDF(false) },
                                        { label: '📄 選取卡片 → PDF', fn: () => exportPDF(true) },
                                        { label: '📝 整個白板 → Markdown', fn: () => exportMarkdown(false) },
                                        { label: '📝 選取卡片 → Markdown', fn: () => exportMarkdown(true) },
                                    ],
                                },
                                {
                                    group: '白板資料（可再匯入回來）',
                                    items: [
                                        { label: '⬇️ 匯出 JSON', fn: () => exportJSON(getSnapshot(editor.store) as TLEditorSnapshot, board.name) },
                                        { label: '⬆️ 匯入 JSON', fn: () => jsonInputRef.current?.click() },
                                    ],
                                },
                            ].map(({ group, items }, gi) => (
                                <div key={group}>
                                    <div style={{
                                        padding: gi === 0 ? '6px 16px 4px' : '8px 16px 4px',
                                        fontSize: 10.5, fontWeight: 700, letterSpacing: '0.06em',
                                        color: T.textMuted, textTransform: 'uppercase',
                                        borderTop: gi === 0 ? 'none' : `1px solid ${T.borderLight}`,
                                        marginTop: gi === 0 ? 0 : 4,
                                    }}>{group}</div>
                                    {items.map(({ label, fn }) => (
                                        <div key={label} onClick={() => { fn(); setShowExportMenu(false) }}
                                            style={{ padding: '8px 16px', cursor: 'pointer', fontSize: 13, color: T.textPrimary }}
                                            onMouseEnter={e => (e.currentTarget.style.background = T.bgHover)}
                                            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                                        >{label}</div>
                                    ))}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
                <input ref={jsonInputRef} type="file" accept="application/json" style={{ display: 'none' }}
                    onChange={e => { const f = e.target.files?.[0]; if (f) importJSON(f, d => loadSnapshot(editor.store, sanitizeSnapshot(d.snapshot!))); e.target.value = '' }}
                />
            </div>
            <input ref={imageInputRef} type="file" accept="image/*" multiple style={{ display: 'none' }}
                onChange={e => {
                    const files = Array.from(e.target.files ?? [])
                    e.target.value = ''
                    if (files.length === 0) return

                    // 多張時格狀排列（每行 4 張），整塊置中於目前視窗。
                    // 位置依索引算出，所以即使各檔壓縮完成順序不一，排列也不會重疊。
                    const COLS = 4, GAP = 20, CARD_W = 280, CARD_H = 200
                    const cols = Math.min(files.length, COLS)
                    const rows = Math.ceil(files.length / COLS)
                    const totalW = cols * CARD_W + (cols - 1) * GAP
                    const totalH = rows * CARD_H + (rows - 1) * GAP
                    const vp = editor.getViewportPageBounds()
                    const startX = vp.x + vp.w / 2 - totalW / 2
                    const startY = vp.y + vp.h / 2 - totalH / 2

                    files.forEach((file, i) => {
                        const x = startX + (i % COLS) * (CARD_W + GAP)
                        const y = startY + Math.floor(i / COLS) * (CARD_H + GAP)
                        const reader = new FileReader()
                        reader.onload = async () => {
                            const compressed = await compressImage(reader.result as string)
                            await createImageShape(compressed, { x, y, w: CARD_W, h: CARD_H })
                        }
                        reader.readAsDataURL(file)
                    })
                }}
            />
            <div style={{ pointerEvents: 'auto' }}>{menuElement}</div>
        </div>
    )
}
