import { useState, useEffect, useCallback } from 'react'
import { db, trimBackups, type BoardRecord } from '../db'
import type { DeletedCardRecord, BoardTemplateRecord } from '../db'
import { loadAllBoards, saveBoard, deleteBoard, generateId, uniqueName, replaceAllBoards, validateRestoreBoards } from '../utils/boardDb'
import { emitAppEvent } from '../utils/appEvents'
import { TRASH_EXPIRE_MS } from '../constants'
import { clearSyncState } from '../sync/syncState'
import {
    getSnapshotStore, withUpdatedStore, toMutableSnapshot, toTLEditorSnapshot,
} from '../utils/snapshot'
import { saveCardToTrash, getCardPreview, purgeTrashedCards } from '../utils/trashUtils'
import { cleanupOrphanBoardCards, sanitizeBoards } from '../utils/boardSanitize'
import { ensurePageScaffold, nextAppendX, lastShapeIndex, insertRestoredShape } from '../utils/snapshotCards'
import { planRestore } from '../utils/mcpTools'
import { useAutoBackup } from './useAutoBackup'
import { useImageMigration } from './useImageMigration'
import { useSidebar } from './useSidebar'
import { useTrash } from './useTrash'
import { useNavigation } from './useNavigation'
import { useBoardCRUD } from './useBoardCRUD'
import { useFolder } from './useFolder'
import { useJournal } from './useJournal'
import { useInboxCards } from './useInboxCards'
import { useTags } from './useTags'
import { useTodoEdits } from './useTodoEdits'
import { useCardEdits } from './useCardEdits'
import { useCloudSync } from './useCloudSync'
import { showToast } from '../utils/toast'


export function useBoardManager() {
    const [boards, setBoards] = useState<BoardRecord[]>([])
    const [activeBoardId, setActiveBoardId] = useState<string | null>(null)
    const [loading, setLoading] = useState(true)

    const { triggerAutoBackup } = useAutoBackup(boards)
    const { migrating: imageMigrating, migrateAllNow } = useImageMigration({ boards, setBoards, activeBoardId, enabled: !loading })
    const { sidebarCollapsed, handleToggleCollapse } = useSidebar()
    const {
        trashCount, recentlyTrashedShapeIds, refreshTrashCount,
        handleSoftDeleteBoard, handleDelete, handleRestoreBoard,
        handleEmptyTrash, handleCardTrashed,
    } = useTrash({ boards, setBoards, activeBoardId, setActiveBoardId })
    const {
        navigationStack, setNavigationStack, jumpRef,
        handleBack, handleJump, handleGoToInbox,
    } = useNavigation({ activeBoardId, setActiveBoardId })
    const {
        handleSaveBoard, handleCreateBoard, handleRename,
        handleSetStatus, handleReorderBoards,
    } = useBoardCRUD({ boards, setBoards, activeBoardId })
    const {
        handleCreateFolder, handleSetFolder, handleDeleteFolder,
    } = useFolder({ boards, setBoards })
    const { handleSetJournal, handleSaveJournal, handleCreateJournalBoard } = useJournal({ boards, setBoards })
    const {
        handleAddCardToInbox, handleAddTodoToInbox, handleMoveCardToBoard, handleMoveCardsToBoard,
        handleUpdateInboxCardProps,
    } = useInboxCards({ boards, setBoards })
    const { handleRewriteTag } = useTags({ boards, setBoards })
    const { handleEditTodo, handleAddTodoCard, handleAddTodoItem } = useTodoEdits({ boards, setBoards })
    const { handleUpdateCardText } = useCardEdits({ boards, setBoards })
    const { syncStatus } = useCloudSync({ setBoards, activeBoardId, setActiveBoardId, enabled: !loading })

    useEffect(() => {
        navigator.storage?.persist?.().then(granted => {
            if (!granted) console.warn('[Storage] 持久化未授權，資料可能被清除')
        })
        loadAllBoards().then(async loaded => {
            // 啟動即清理超量自動備份（每份備份含全 vault base64 圖片，30 份會撐到數 GB）。
            // 只刪 key、不載 blob，記憶體成本低；放在 render 前先回收。
            try {
                const trimmed = await trimBackups()
                if (trimmed > 0) console.log(`[backup] 已清理 ${trimmed} 份超量備份`)
            } catch (err) { console.error('[backup] trimBackups 失敗', err) }

            // Auto-cleanup expired trash items
            const cutoff = Date.now() - TRASH_EXPIRE_MS
            const expiredBoards = loaded.filter(b => b.deletedAt && b.deletedAt < cutoff)
            for (const b of expiredBoards) await deleteBoard(b.id)
            try {
                const expiredCards: DeletedCardRecord[] = await db.table('deletedCards').where('deletedAt').below(cutoff).toArray()
                // 先刪記錄、再只刪沒人引用的實體檔（P0 D1：複製出來的卡共用同一個檔）
                await purgeTrashedCards(expiredCards)
            } catch { /* table may not exist on first run before migration */ }

            const active = loaded.filter(b => !b.deletedAt)
            const sanitized = await sanitizeBoards(active)
            setBoards(sanitized)
            const firstId = sanitized[0]?.id ?? null
            setActiveBoardId(firstId)
            if (firstId) setNavigationStack([firstId])
            setLoading(false)
            refreshTrashCount()
        })
        // 這段是「開機一次」的載入流程（清備份、清過期垃圾桶、sanitize、設起始白板）。
        // 依賴 ESLint 想補的兩個就會在它們變動時重跑整段開機，故刻意留空陣列。
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const handleSwitch = useCallback((id: string) => {
        if (id !== activeBoardId) {
            triggerAutoBackup()
            const board = boards.find(b => b.id === id)
            if (board) {
                const updated = { ...board, lastVisitedAt: Date.now() }
                saveBoard(updated)
                setBoards(prev => prev.map(b => b.id === id ? updated : b))
            }
            setActiveBoardId(id)
            setNavigationStack([id])
        }
    }, [activeBoardId, boards, triggerAutoBackup, setNavigationStack])

    const handleSwitchToChild = useCallback((childId: string) => {
        const child = boards.find(b => b.id === childId)
        if (child) {
            const updated = { ...child, lastVisitedAt: Date.now() }
            saveBoard(updated)
            setBoards(prev => prev.map(b => b.id === childId ? updated : b))
        }
        setActiveBoardId(childId)
        setNavigationStack(prev => {
            const idx = prev.indexOf(childId)
            if (idx >= 0) return prev.slice(0, idx + 1)
            return [...prev, childId]
        })
    }, [boards, setNavigationStack])

    const handleNew = useCallback(() => {
        const name = uniqueName(`白板 ${boards.length + 1}`, boards)
        const newBoard: BoardRecord = { id: generateId(), name, snapshot: null, thumbnail: null, updatedAt: Date.now() }
        saveBoard(newBoard)
        setBoards(prev => [...prev, newBoard])
        setActiveBoardId(newBoard.id)
        setNavigationStack([newBoard.id])
    }, [boards, setNavigationStack])

    // N19：從白板模板一鍵新建白板。snapshot 深拷貝解耦（避免與模板/其他板共用參照）；
    // 載入時 WhiteboardTools 會 sanitize，故此處不再處理。
    const handleCreateBoardFromTemplate = useCallback((template: BoardTemplateRecord) => {
        const name = uniqueName(template.name, boards)
        const snapshot = template.snapshot ? structuredClone(template.snapshot) : null
        const newBoard: BoardRecord = { id: generateId(), name, snapshot, thumbnail: template.thumbnail ?? null, updatedAt: Date.now() }
        saveBoard(newBoard)
        setBoards(prev => [...prev, newBoard])
        setActiveBoardId(newBoard.id)
        setNavigationStack([newBoard.id])
    }, [boards, setNavigationStack])

    const handlePermanentDeleteBoard = useCallback(async (id: string) => {
        try {
            await deleteBoard(id)
        } catch (err) {
            console.error('[handlePermanentDeleteBoard] DB 刪除失敗', err)
            showToast('刪除失敗，請重試。', 'error')
            return
        }

        const orphanChildren = boards.filter(b => b.parentId === id)
        orphanChildren.forEach(b => saveBoard({ ...b, parentId: null }))

        const next = boards
            .filter(b => b.id !== id)
            .map(b => b.parentId === id ? { ...b, parentId: null } : b)

        if (activeBoardId === id) setActiveBoardId(next[0]?.id ?? null)

        const cleaned = next.map(b => {
            if (!b.snapshot) return b
            const newSnap = cleanupOrphanBoardCards(b.snapshot, id)
            if (newSnap === b.snapshot) return b
            const updated = { ...b, snapshot: newSnap }
            saveBoard(updated)
            return updated
        })

        setBoards(cleaned)
        emitAppEvent('cleanup-orphan-board-cards', { deletedBoardId: id })
        refreshTrashCount()
    }, [activeBoardId, boards, refreshTrashCount])

    /**
     * 批次軟刪除白板（單板刪除也走這裡，見下方的單板包裝）。
     *
     * 為什麼是批次、而不讓呼叫端自己跑迴圈：moveToInbox 要把卡片併進收件匣，
     * 而收件匣的 snapshot 是從 `boards` closure 讀的。同一個 tick 內連續呼叫單板版時，
     * 第二次讀到的仍是「還沒被追加過」的舊 snapshot → 後者覆蓋前者，
     * 結果只有最後一塊板的卡片真的進到收件匣。所以合併必須在一次走訪內完成、只存一次。
     */
    const handleSoftDeleteBoardsWithInboxMove = useCallback(async (boardIds: string[], moveToInbox: boolean) => {
        const targets = boardIds
            .map(id => boards.find(b => b.id === id))
            .filter((b): b is BoardRecord => !!b)
        if (targets.length === 0) return

        let inboxUpdated: BoardRecord | null = null

        if (moveToInbox) {
            const inboxBoard = boards.find(b => b.isInbox)
            const cardShapes = targets.flatMap(board => board.snapshot
                ? Object.values(getSnapshotStore(board.snapshot)).filter(
                    s => s.typeName === 'shape' && s.type === 'card'
                )
                : []
            )

            if (inboxBoard && cardShapes.length > 0) {
                const snap = toMutableSnapshot(inboxBoard.snapshot)
                const st = snap.document.store

                const pageId = ensurePageScaffold(st)
                let lastIndex = lastShapeIndex(st)
                let offsetX = nextAppendX(st)

                for (const shape of cardShapes) {
                    lastIndex = lastIndex + 'V'
                    const newId = `shape:ibm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
                    st[newId] = {
                        ...structuredClone(shape),
                        id: newId,
                        parentId: pageId,
                        x: offsetX,
                        y: 100,
                        index: lastIndex,
                    }
                    offsetX += (shape.props?.w ?? 240) + 40
                }

                inboxUpdated = { ...inboxBoard, snapshot: toTLEditorSnapshot(snap), updatedAt: Date.now() }
                await saveBoard(inboxUpdated)
            }
        }

        // updatedAt 同步推進，理由同 useTrash.handleSoftDeleteBoard（刪除必須贏過舊版編輯）
        const deletedNow = Date.now()
        for (const board of targets) {
            await saveBoard({ ...board, deletedAt: deletedNow, updatedAt: deletedNow })
        }

        const deletedIds = new Set(targets.map(b => b.id))
        if (activeBoardId && deletedIds.has(activeBoardId)) {
            const next = boards.filter(b => !deletedIds.has(b.id))
            setActiveBoardId(next[0]?.id ?? null)
        }

        setBoards(prev => {
            const filtered = prev.filter(b => !deletedIds.has(b.id))
            if (inboxUpdated) {
                return filtered.map(b => b.id === inboxUpdated!.id ? inboxUpdated! : b)
            }
            return filtered
        })

        await refreshTrashCount()
    }, [boards, activeBoardId, refreshTrashCount])

    /**
     * 把某塊白板上的單張卡片丟進垃圾桶（Inbox Triage、MCP 的 trash_card 用）。跨 snapshot 與
     * deletedCards 兩個領域，故與其他跨領域 handler 一樣留在合成層。
     * 走與編輯器內刪卡相同的順序：先存檔進垃圾桶 → 再從 snapshot 與 editor 移除。
     * 回傳有沒有丟成功（白板或卡片不在＝false）。
     */
    const handleTrashCard = useCallback(async (boardId: string, shapeId: string): Promise<boolean> => {
        const sourceBoard = boards.find(b => b.id === boardId && !b.deletedAt)
        if (!sourceBoard?.snapshot) return false
        const store = getSnapshotStore(sourceBoard.snapshot)
        const shape = store[shapeId]
        if (!shape) return false

        // 先登記，Ctrl+Z 把 shape 加回 editor 時才會連帶撤銷這筆垃圾桶記錄
        recentlyTrashedShapeIds.current.add(shapeId)
        await saveCardToTrash(
            shapeId, structuredClone(shape), sourceBoard.id, sourceBoard.name,
            String(shape.props?.type ?? 'text'), getCardPreview(shape),
        )

        const newStore = { ...store }
        delete newStore[shapeId]
        const updated: BoardRecord = {
            ...sourceBoard,
            snapshot: withUpdatedStore(sourceBoard.snapshot, newStore),
            updatedAt: Date.now(),
        }
        await saveBoard(updated)
        setBoards(prev => prev.map(b => b.id === sourceBoard.id ? updated : b))

        // 只有正開著的那塊板 editor 裡有這張卡；別塊板收到也找不到這個 id，不會誤刪
        emitAppEvent('delete-shape-from-editor', { shapeId })
        await refreshTrashCount()
        return true
    }, [boards, recentlyTrashedShapeIds, refreshTrashCount])

    /**
     * 從垃圾桶把一張卡放回原本的白板（MCP 的 restore_card）。handleTrashCard 的反向：
     * 先寫回 snapshot 與 state、再刪垃圾桶記錄——中途失敗的話卡還在垃圾桶，不會兩邊都沒有。
     * 原白板正開著的話，發 restore-deleted-card 讓 editor 即時建出來（同垃圾桶面板的還原）。
     * 回傳 { boardId, boardName } 或錯誤訊息字串。
     */
    const handleRestoreTrashedCard = useCallback(async (shapeId: string, boardId: string | null): Promise<{ boardId: string; boardName: string } | string> => {
        const records: DeletedCardRecord[] = await db.table('deletedCards').where('shapeId').equals(shapeId).toArray()
        const plan = planRestore(boards, records, shapeId, boardId)
        if (!plan.ok) return plan.error
        const record = records.find(r => r.id === plan.recordId)!
        const board = boards.find(b => b.id === plan.boardId)!
        const snapshot = insertRestoredShape(board.snapshot, record.shapeData)
        if (!snapshot) return '垃圾桶裡這筆記錄的資料格式不對，無法還原'

        const updated: BoardRecord = { ...board, snapshot, updatedAt: Date.now() }
        await saveBoard(updated)
        setBoards(prev => prev.map(b => b.id === board.id ? updated : b))
        await db.table('deletedCards').delete(record.id)
        // 帶 snapshot 裡那份（父層已校正），editor 建出來的才會跟存檔一致
        emitAppEvent('restore-deleted-card', { ...record, shapeData: getSnapshotStore(snapshot)[shapeId], clearHistory: true })
        emitAppEvent('trash-count-changed')   // 側邊欄計數與垃圾桶面板都聽這個
        return { boardId: board.id, boardName: board.name }
    }, [boards])

    const handleTrashInboxCard = useCallback(async (shapeId: string) => {
        const inbox = boards.find(b => b.isInbox)
        if (inbox) await handleTrashCard(inbox.id, shapeId)
    }, [boards, handleTrashCard])

    /**
     * 還原自動備份：清空 boards 表，灌入備份裡的那批。
     *
     * ⚠️ **`clearSyncState()` 不是順手清快取，是防資料遺失的必要步驟。**
     *
     * `db.clear()` 繞過了 `deleteBoard`，所以「備份裡沒有、但雲端有」的板，在還原後
     * 就只是**本機不存在**而已。而同步引擎判斷「本機刪掉了」的依據是
     * 「雲端有、本機沒有、而且 syncState 記得我們推過它」——記錄還在的話，
     * 這些板會被判成本機已刪 ⇒ **推墓碑 ⇒ 雲端與另一台裝置上的那些板一起消失**。
     * 還原一份三天前的備份，就這樣把三天內在另一台建的板全刪了，而且沒有任何提示。
     *
     * 清掉記錄之後，那些板變成「雲端有、本機沒有、我們沒推過」＝正常拉回來。
     * 代價是所有還原回來的板會被重推一次（跟換帳號登入同一條路徑），這是可接受的。
     *
     * ⚠️ 副作用要知道：備份裡沒有的板**會從雲端回來**，而不是消失。
     * 真的想刪掉它們要走正常的刪除流程（那才會推正確的墓碑）。
     */
    const handleRestore = useCallback(async (restoredBoards: BoardRecord[]) => {
        // RC27：updatedAt 一律推進到現在。沿用備份裡的時間的話，雲端那份比較新 ⇒
        // 同步引擎把剛還原的內容拉回去蓋掉；雲端資料壞掉時（2026-10-05 事故）就等於白還原。
        // P0 修復 3：先驗證、再在單一交易裡整批取代；失敗就丟錯給 UI（不讓使用者以為還原成功），
        // 資料庫維持原樣，後面的 clearSyncState／切換 state 都不會執行。
        const checked = validateRestoreBoards(restoredBoards)
        if (!checked.ok) throw new Error(checked.error)
        const now = Date.now()
        const boards = checked.boards.map(b => ({ ...b, updatedAt: now }))
        // 白板上 debounce 中的編輯先寫掉：那次寫入排在還原交易之前，
        // 還原成功後不會被白板卸載時的補存蓋回去；還原失敗時那段編輯也已經存好。
        emitAppEvent('flush-pending-board-save')
        await replaceAllBoards(boards)
        clearSyncState()
        // 備份含垃圾桶（RC26）：垃圾桶的板寫回資料庫，但不能出現在側欄
        const live = boards.filter(b => !b.deletedAt)
        setBoards(live)
        const firstId = live[0]?.id ?? null
        setActiveBoardId(firstId)
        if (firstId) setNavigationStack([firstId])
        refreshTrashCount()
    }, [setNavigationStack, refreshTrashCount])

    return {
        boards,
        activeBoardId,
        loading,
        navigationStack,
        sidebarCollapsed,
        jumpRef,
        trashCount,
        refreshTrashCount,
        handleSaveBoard,
        handleCreateBoard,
        handleSwitch,
        handleSwitchToChild,
        handleBack,
        handleNew,
        handleCreateBoardFromTemplate,
        handleRename,
        handleDelete,
        handleSoftDeleteBoard,
        handleSoftDeleteBoardsWithInboxMove,
        handlePermanentDeleteBoard,
        handleRestoreBoard,
        handleEmptyTrash,
        handleCardTrashed,
        handleJump,
        handleSetJournal,
        handleCreateJournalBoard,
        handleSetStatus,
        handleRestore,
        handleSaveJournal,
        handleMoveCardToBoard,
        handleMoveCardsToBoard,
        handleToggleCollapse,
        handleGoToInbox,
        handleReorderBoards,
        handleAddCardToInbox, handleAddTodoToInbox,
        handleUpdateInboxCardProps,
        handleTrashInboxCard,
        handleRestoreTrashedCard,
        handleTrashCard,
        recentlyTrashedShapeIds,
        handleCreateFolder,
        handleSetFolder,
        handleDeleteFolder,
        handleRewriteTag,
        handleEditTodo, handleAddTodoCard, handleAddTodoItem, handleUpdateCardText,
        imageMigrating,
        migrateAllNow,
        syncStatus,
    }
}
