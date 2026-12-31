import { useCallback } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import type { BoardRecord } from '../db'
import { saveBoard } from '../utils/boardDb'
import type { SnapshotShapeProps } from '../utils/snapshot'
import { getSnapshotStore, withUpdatedStore, toMutableSnapshot, toTLEditorSnapshot } from '../utils/snapshot'
import { ensurePageScaffold, nextAppendX, gridLayout } from '../utils/snapshotCards'
import { appendQuickCaptureCard } from '../utils/quickCaptureCard'
import { emitAppEvent } from '../utils/appEvents'
import { stageMeta, UNSTAGE_META } from '../utils/staging'

/** useInboxCards 需共用的核心 board state（由 useBoardManager 傳入） */
export interface InboxCardsSharedState {
    boards: BoardRecord[]
    setBoards: Dispatch<SetStateAction<BoardRecord[]>>
}

/**
 * 收件匣卡片領域：快速建立文字卡至收件匣、把收件匣卡片移動到目標白板。
 * - handleAddCardToInbox：更新 inbox snapshot（供非 inbox 板算 inboxCardCount）＋ 發 quick-capture-card
 *   事件（供 inbox 板 editor 即時顯示）。
 * - handleMoveCardsToBoard：從來源板（sourceBoardId，省略則預設收件匣）移除一或多張 shape、
 *   送進目標白板的**暫存區**（meta.staged，見 utils/staging.ts），逐張發 delete-shape-from-editor 事件；
 *   目標板若正開著，發 add-staged-shapes-to-editor 讓它的暫存區即時出現。可泛用於任意白板。
 * - handleMoveCardToBoard：單卡版，委派給 handleMoveCardsToBoard（保留既有 API、預設 inbox 來源）。
 * - handleUpdateInboxCardProps：在編輯器外 patch 收件匣某卡的 props（Inbox Triage 標任務/優先序用），
 *   同時發 update-shape-props-in-editor 事件讓已掛載的 editor 跟上。
 */
export function useInboxCards(state: InboxCardsSharedState) {
    const { boards, setBoards } = state

    /**
     * 回傳實際搬了幾張（0＝沒搬）。搬完一律清掉兩塊板 editor 的復原紀錄——
     * 否則在來源板按 Ctrl+Z 會把卡叫回來、目標板暫存區還有一份，變成兩張；在目標板按則會把卡弄丟。
     * （原本只有 MCP 的 move_card 清，手動「移到白板」沒清，就踩到上面那種兩份。）
     */
    const handleMoveCardsToBoard = useCallback((
        shapeIds: string[], targetBoardId: string, sourceBoardId?: string,
        /**
         * 來源板正開著時，editor 裡的那份 shape（收件匣新版用）。自動存檔有 500ms 延遲，
         * 剛改完內容就按「移到白板」的話，boards 裡的 snapshot 還是舊的，用它會把剛打的字弄丟。
         */
        liveShapes?: Record<string, unknown>,
    ): number => {
        // 來源板：指定則用指定的，否則預設收件匣（單卡委派與舊行為）
        const sourceBoard = sourceBoardId
            ? boards.find(b => b.id === sourceBoardId)
            : boards.find(b => b.isInbox)
        if (!sourceBoard?.snapshot || sourceBoard.id === targetBoardId) return 0
        // 目標板不在就整個不動：以前會照樣從來源板刪掉，卡就沒了
        const targetBoard = boards.find(b => b.id === targetBoardId && !b.deletedAt)
        if (!targetBoard) return 0
        const srcStore = getSnapshotStore(sourceBoard.snapshot)

        // 只搬仍存在於來源板的 shape
        const moving = shapeIds.flatMap(id => {
            // editor 裡剛建、還沒自動存檔的卡也算（snapshot 裡還沒有它）
            const shape = (liveShapes?.[id] as typeof srcStore[string] | undefined) ?? srcStore[id]
            return shape ? [{ id, shape }] : []
        })
        if (moving.length === 0) return 0

        // Compute updated source (shapes removed)
        const newSourceStore = { ...srcStore }
        for (const { id } of moving) delete newSourceStore[id]
        const updatedSource: BoardRecord = {
            ...sourceBoard,
            snapshot: withUpdatedStore(sourceBoard.snapshot, newSourceStore),
            updatedAt: Date.now(),
        }
        saveBoard(updatedSource)

        // Compute updated target (shapes appended, laid out as a grid — D6：避免一路往右排成長龍)
        const stagedShapes: unknown[] = []
        const snap = toMutableSnapshot(targetBoard.snapshot)
        const st = snap.document.store
        const pageId = ensurePageScaffold(st)
        // 網格錨在既有內容右側（nextAppendX），整批以近正方形排列、不與既有卡重疊
        const dims = moving.map(({ shape }) => ({
            w: (shape as { props?: { w?: number } }).props?.w ?? 240,
            h: (shape as { props?: { h?: number } }).props?.h ?? 180,
        }))
        const positions = gridLayout(dims, nextAppendX(st), 100)
        // 送進目標板的「暫存區」（meta.staged）：畫布上看不到，等使用者從左側面板拖上去。
        // 座標仍照網格給，只是備用（放上白板時會重新決定位置）。
        // 收件匣沒有暫存區（MCP 的 move_card 搬回收件匣時）：直接照網格放上畫布。
        const now = Date.now()
        moving.forEach(({ id, shape }, i) => {
            const clone = structuredClone(shape)
            const meta = clone.meta as Record<string, unknown> | undefined
            st[id] = { ...clone, parentId: pageId, x: positions[i].x, y: positions[i].y, meta: targetBoard.isInbox ? { ...(meta ?? {}), ...UNSTAGE_META } : stageMeta(meta, sourceBoard.name, now) }
            stagedShapes.push(st[id])
        })
        const updatedTarget: BoardRecord = { ...targetBoard, snapshot: toTLEditorSnapshot(snap), updatedAt: Date.now() }
        saveBoard(updatedTarget)

        setBoards(prev => prev.map(b => {
            if (b.id === updatedSource.id) return updatedSource
            if (b.id === targetBoardId) return updatedTarget
            return b
        }))

        // 來源板若正開著，逐張通知 editor 即時移除；目標板若正開著，讓它的暫存區即時出現這幾張。
        // 兩個事件都帶 boardId，只有對應那塊板的 editor 會動手。
        const clearHistory = true
        for (const { id } of moving) emitAppEvent('delete-shape-from-editor', { shapeId: id, boardId: sourceBoard.id, clearHistory })
        emitAppEvent('add-staged-shapes-to-editor', { boardId: targetBoardId, shapes: stagedShapes, clearHistory })
        return moving.length
    }, [boards, setBoards])

    const handleMoveCardToBoard = useCallback(
        (shapeId: string, targetBoardId: string) => handleMoveCardsToBoard([shapeId], targetBoardId),
        [handleMoveCardsToBoard],
    )

    // 回傳新卡的 shapeId（MCP 的 add_to_inbox 要回給 Claude）；沒有收件匣回 null
    // source='claude'：MCP 的 add_to_inbox，記在 meta 讓收件匣能篩「Claude 放的」
    const handleAddCardToInbox = useCallback((text: string, source?: 'claude'): string | null => {
        const inboxBoard = boards.find(b => b.isInbox)
        if (!inboxBoard) return null

        // 建卡本身抽到 utils/quickCaptureCard.ts，與手機 PWA 速記共用同一份實作
        const { snapshot, shapeId: newShapeId, x: slotX, y: slotY } =
            appendQuickCaptureCard(inboxBoard.snapshot, text, 'qc', undefined, 'grid', source ? { source } : undefined)

        const updated = { ...inboxBoard, snapshot, updatedAt: Date.now() }
        saveBoard(updated)
        setBoards(prev => prev.map(b => b.id === inboxBoard.id ? updated : b))

        // 事件帶存檔裡的那份文字（已轉成 HTML），editor 端建的卡才會跟 snapshot 一致
        const savedText = String(getSnapshotStore(snapshot)[newShapeId]?.props?.text ?? text)
        const savedMeta = getSnapshotStore(snapshot)[newShapeId]?.meta as Record<string, unknown> | undefined
        emitAppEvent('quick-capture-card', { text: savedText, x: slotX, y: slotY, shapeId: newShapeId, meta: savedMeta })
        return newShapeId
    }, [boards, setBoards])

    /**
     * 在收件匣建一張**單項待辦卡**（週回顧「下週目標 → 待辦」用）。
     * 同 handleAddCardToInbox 走 snapshot＋事件兩條路；事件帶的 kind 取自存好的 snapshot，
     * editor 端才會拿到同一個待辦 id。
     */
    const handleAddTodoToInbox = useCallback((text: string, title: string, dueDate: string | null): string | null => {
        const inboxBoard = boards.find(b => b.isInbox)
        if (!inboxBoard) return null
        const { snapshot, shapeId, x, y } = appendQuickCaptureCard(inboxBoard.snapshot, text, 'goal', { title, dueDate })
        const updated = { ...inboxBoard, snapshot, updatedAt: Date.now() }
        saveBoard(updated)
        setBoards(prev => prev.map(b => b.id === inboxBoard.id ? updated : b))
        const p = getSnapshotStore(snapshot)[shapeId]?.props as { type: 'todo'; text: string; todos: { id: string; text: string; checked: boolean; dueDate: string | null }[] }
        emitAppEvent('quick-capture-card', { text, x, y, shapeId, kind: { type: p.type, text: p.text, todos: p.todos } })
        return shapeId
    }, [boards, setBoards])

    const handleUpdateInboxCardProps = useCallback((shapeId: string, patch: Partial<SnapshotShapeProps>) => {
        const inboxBoard = boards.find(b => b.isInbox)
        if (!inboxBoard?.snapshot) return
        const store = getSnapshotStore(inboxBoard.snapshot)
        const shape = store[shapeId]
        if (!shape) return

        const newStore = { ...store, [shapeId]: { ...shape, props: { ...shape.props, ...patch } } }
        const updated: BoardRecord = {
            ...inboxBoard,
            snapshot: withUpdatedStore(inboxBoard.snapshot, newStore),
            updatedAt: Date.now(),
        }
        saveBoard(updated)
        setBoards(prev => prev.map(b => b.id === inboxBoard.id ? updated : b))

        // 收件匣此刻可能正是 active editor 顯示的板；不同步的話 editor 的自動存檔會用舊 props 覆蓋回去
        emitAppEvent('update-shape-props-in-editor', { shapeId, props: patch })
    }, [boards, setBoards])

    return {
        handleAddCardToInbox,
        handleAddTodoToInbox,
        handleMoveCardToBoard,
        handleMoveCardsToBoard,
        handleUpdateInboxCardProps,
    }
}
