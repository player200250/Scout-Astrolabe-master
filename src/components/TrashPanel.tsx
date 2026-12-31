import { useEffect, useState, useCallback, useRef } from 'react'
import { db } from '../db'
import type { BoardRecord, DeletedCardRecord } from '../db'
import { emitAppEvent, onAppEvent } from '../utils/appEvents'
import { purgeTrashedCards } from '../utils/trashUtils'
import { releaseStoredFiles, storedNameOfTrashedCard } from '../utils/localCleanup'
import { T } from '../theme/tokens'
import { showToast } from '../utils/toast'
import { FullscreenPanel } from './ui/FullscreenPanel'
import { Icon } from './ui/icons'
import { CARD_TYPE_ICON } from '../utils/cardMeta'
import type { CardType } from './card-shape/type/CardShape'

interface TrashPanelProps {
    onClose: () => void
    onRestoreBoard: (id: string) => void
    onPermanentDeleteBoard: (id: string) => void
    onEmptyTrash: () => void | Promise<void>
    /** 把卡寫回原白板的存檔並刪垃圾桶記錄（useBoardManager.handleRestoreTrashedCard）；回錯誤訊息字串表示失敗 */
    onRestoreCard: (shapeId: string, boardId: string) => Promise<unknown>
}

type Tab = 'cards' | 'boards'

function relativeTime(ts: number): string {
    const diff = Date.now() - ts
    const days = Math.floor(diff / 86400000)
    if (days === 0) return '今天'
    if (days === 1) return '1 天前'
    return `${days} 天前`
}

function daysLeft(ts: number): number {
    return Math.max(0, 14 - Math.floor((Date.now() - ts) / 86400000))
}

export function TrashPanel({
    onClose,
    onRestoreBoard,
    onPermanentDeleteBoard,
    onEmptyTrash,
    onRestoreCard,
}: TrashPanelProps) {
    const [tab, setTab] = useState<Tab>('cards')
    const [deletedCards, setDeletedCards] = useState<DeletedCardRecord[]>([])
    const [deletedBoards, setDeletedBoards] = useState<BoardRecord[]>([])
    const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null)
    const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

    // 外框、標題列、關閉鈕由 FullscreenPanel 提供
    const panelBg = T.bgPanel
    const text    = T.textPrimary
    const muted   = T.textMuted
    const border  = T.borderLight
    const hoverBg = T.bgApp
    const tabActive = T.textPrimary
    const tabInactive = T.textMuted

    const requestConfirm = useCallback((id: string) => {
        if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current)
        setConfirmingDeleteId(id)
        confirmTimerRef.current = setTimeout(() => setConfirmingDeleteId(null), 2000)
    }, [])

    const cancelConfirm = useCallback(() => {
        if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current)
        setConfirmingDeleteId(null)
    }, [])

    useEffect(() => () => { if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current) }, [])

    const load = useCallback(async () => {
        try {
            const cards: DeletedCardRecord[] = await db.table('deletedCards').orderBy('deletedAt').reverse().toArray()
            setDeletedCards(cards)
        } catch { setDeletedCards([]) }
        try {
            const boards: BoardRecord[] = await db.table('boards').where('deletedAt').above(0).toArray()
            boards.sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
            setDeletedBoards(boards)
        } catch { setDeletedBoards([]) }
    }, [])

    useEffect(() => { load() }, [load])

    useEffect(() => {
        return onAppEvent('trash-count-changed', () => { load() })
    }, [load])

    useEffect(() => {
        const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
        window.addEventListener('keydown', handler)
        return () => window.removeEventListener('keydown', handler)
    }, [onClose])

    const handleRestoreCard = useCallback(async (record: DeletedCardRecord) => {
        // 不能只發事件讓開著的 editor 建回去：原白板沒開時卡就只剩垃圾桶記錄、一刪就消失。
        // 改走寫回存檔的那條路（同 MCP restore_card），開著的白板由它順便即時建出來。
        try {
            const result = await onRestoreCard(record.shapeId, record.boardId)
            if (typeof result === 'string') { showToast(result, 'error'); return }
            setDeletedCards(prev => prev.filter(c => c.id !== record.id))
        } catch (err) {
            console.error('[Trash] 還原卡片失敗', err)
            showToast('還原失敗，請重試。', 'error')
        }
    }, [onRestoreCard])

    const handlePermanentDeleteCard = useCallback(async (id: string) => {
        const record: DeletedCardRecord | undefined = await db.table('deletedCards').get(id)
        if (record) {
            emitAppEvent('permanent-delete-shape', { shapeId: record.shapeId, boardId: record.boardId })
            // 先刪記錄、再只刪「已經沒人引用」的實體檔：複製出來的卡共用同一個檔（P0 D1）
            await purgeTrashedCards([record])
        } else {
            await db.table('deletedCards').delete(id)
        }
        setDeletedCards(prev => prev.filter(c => c.id !== id))
        emitAppEvent('trash-count-changed')
    }, [])

    const handleRestoreBoardLocal = useCallback(async (id: string) => {
        await db.table('boards').update(id, { deletedAt: undefined })
        await onRestoreBoard(id)
        setDeletedBoards(prev => prev.filter(b => b.id !== id))
    }, [onRestoreBoard])

    const handlePermanentDeleteBoardLocal = useCallback((id: string) => {
        onPermanentDeleteBoard(id)
        setDeletedBoards(prev => prev.filter(b => b.id !== id))
    }, [onPermanentDeleteBoard])

    const handleEmptyTrashLocal = useCallback(async () => {
        cancelConfirm()
        const storedNames: string[] = []
        for (const card of deletedCards) {
            emitAppEvent('permanent-delete-shape', { shapeId: card.shapeId, boardId: card.boardId })
            const name = storedNameOfTrashedCard(card)
            if (name) storedNames.push(name)
        }
        await onEmptyTrash()
        // 垃圾桶清空（記錄都刪了）之後才判斷：白板上的複本還在用的檔不能刪（P0 D1）
        await releaseStoredFiles(storedNames)
        setDeletedCards([])
        setDeletedBoards([])
    }, [onEmptyTrash, deletedCards, cancelConfirm])

    const totalCount = deletedCards.length + deletedBoards.length

    const cardTypeLabel: Record<string, string> = {
        text: '文字', todo: '待辦', link: '連結', image: '圖片', board: '白板卡', journal: '日誌',
    }

    return (
        <FullscreenPanel
            title="垃圾桶" titleIcon="trash"
            badge={`${totalCount} 個項目`}
            onClose={onClose}
            // 垃圾桶原本就寫死比其他全螢幕面板更高的 z-index，統一時保留這個層級
            elevated
            padded={false}
            headerContent={(
                <div style={{ display: 'flex', justifyContent: 'flex-end', fontSize: 12, color: muted }}>
                    項目在 14 天後自動永久刪除
                </div>
            )}
            headerActions={(
                <>
                    {totalCount > 0 && (
                        confirmingDeleteId === '__empty__' ? (
                            <div style={{ display: 'flex', gap: 6, animation: 'trashConfirmIn 0.15s ease' }}>
                                <button
                                    onClick={handleEmptyTrashLocal}
                                    style={{
                                        padding: '7px 14px', borderRadius: 8, border: 'none',
                                        background: '#dc2626', color: 'white',
                                        cursor: 'pointer', fontSize: 13, fontWeight: 600,
                                    }}
                                >確認清空</button>
                                <button
                                    onClick={cancelConfirm}
                                    style={{
                                        padding: '7px 12px', borderRadius: 8,
                                        border: `1px solid ${border}`,
                                        background: 'transparent', cursor: 'pointer',
                                        fontSize: 13, color: muted,
                                    }}
                                >取消</button>
                            </div>
                        ) : (
                            <button
                                onClick={() => requestConfirm('__empty__')}
                                style={{
                                    padding: '7px 14px', borderRadius: 8, border: 'none',
                                    background: T.dangerBg,
                                    color: T.dangerText, cursor: 'pointer', fontSize: 13, fontWeight: 600,
                                }}
                            >
                                清空垃圾桶
                            </button>
                        )
                    )}
                </>
            )}
            subHeader={(
                <>
                    <style>{`@keyframes trashConfirmIn { from { opacity: 0; transform: scale(0.92); } to { opacity: 1; transform: scale(1); } }`}</style>
                {/* Tabs */}
                <div style={{
                    display: 'flex', borderBottom: `1px solid ${border}`,
                    padding: '0 24px', background: panelBg, flexShrink: 0,
                }}>
                    {(['cards', 'boards'] as Tab[]).map(t => (
                        <button
                            key={t}
                            onClick={() => setTab(t)}
                            style={{
                                padding: '10px 16px', border: 'none', background: 'transparent',
                                cursor: 'pointer', fontSize: 14,
                                color: tab === t ? tabActive : tabInactive,
                                fontWeight: tab === t ? 600 : 400,
                                borderBottom: tab === t ? `2px solid #3b82f6` : '2px solid transparent',
                                marginBottom: -1,
                            }}
                        >
                            {t === 'cards' ? `卡片 (${deletedCards.length})` : `白板 (${deletedBoards.length})`}
                        </button>
                    ))}
                </div>
                </>
            )}
        >
            <div style={{ padding: '16px 24px' }}>
                {tab === 'cards' && (
                    deletedCards.length === 0
                        ? <Empty label="沒有已刪除的卡片" />
                        : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                {deletedCards.map(card => (
                                    <div key={card.id} style={{
                                        background: panelBg, borderRadius: 10,
                                        border: `1px solid ${border}`,
                                        padding: '12px 16px',
                                        display: 'flex', alignItems: 'center', gap: 12,
                                    }}>
                                        <div style={{
                                            width: 40, height: 40, borderRadius: 8, flexShrink: 0,
                                            background: T.bgApp,
                                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                                            color: T.textMuted,
                                        }}>
                                            {/* 型別圖示走共用的 CARD_TYPE_ICON——垃圾桶原本自己寫了一份只認 5 種的
                                                三元鏈，其餘（便利貼／表格／檔案…）全顯示成同一顆通用圖示。 */}
                                            <span style={{ display: 'flex', transform: 'scale(1.25)' }}>
                                                <Icon name={CARD_TYPE_ICON[card.type as CardType] ?? 'cardText'} size="md" />
                                            </span>
                                        </div>
                                        <div style={{ flex: 1, minWidth: 0 }}>
                                            <div style={{
                                                fontSize: 13, fontWeight: 500, color: text,
                                                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                                            }}>
                                                {card.preview || '（無內容）'}
                                            </div>
                                            <div style={{ fontSize: 11, color: muted, marginTop: 2 }}>
                                                {cardTypeLabel[card.type] ?? card.type} · 來自《{card.boardName}》· {relativeTime(card.deletedAt)} 刪除 · 剩 {daysLeft(card.deletedAt)} 天
                                            </div>
                                        </div>
                                        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                                            <button
                                                onClick={() => handleRestoreCard(card)}
                                                style={{
                                                    padding: '6px 12px', borderRadius: 7,
                                                    border: `1px solid ${border}`,
                                                    background: 'transparent', cursor: 'pointer',
                                                    fontSize: 12, color: text,
                                                }}
                                                onMouseEnter={e => (e.currentTarget.style.background = hoverBg)}
                                                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                                            >
                                                ↩ 還原
                                            </button>
                                            {confirmingDeleteId === card.id ? (
                                                <div style={{ display: 'flex', gap: 4, animation: 'trashConfirmIn 0.15s ease' }}>
                                                    <button
                                                        onClick={() => { cancelConfirm(); handlePermanentDeleteCard(card.id) }}
                                                        style={{
                                                            padding: '6px 10px', borderRadius: 7, border: 'none',
                                                            background: '#dc2626', color: 'white',
                                                            cursor: 'pointer', fontSize: 12, fontWeight: 600,
                                                        }}
                                                    >確認刪除</button>
                                                    <button
                                                        onClick={cancelConfirm}
                                                        style={{
                                                            padding: '6px 8px', borderRadius: 7,
                                                            border: `1px solid ${border}`,
                                                            background: 'transparent', cursor: 'pointer',
                                                            fontSize: 12, color: muted,
                                                        }}
                                                    >取消</button>
                                                </div>
                                            ) : (
                                                <button
                                                    onClick={() => requestConfirm(card.id)}
                                                    style={{
                                                        padding: '6px 12px', borderRadius: 7,
                                                        border: 'none',
                                                        background: T.dangerBg,
                                                        cursor: 'pointer', fontSize: 12, color: T.dangerText,
                                                    }}
                                                >
                                                    永久刪除
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )
                )}

                {tab === 'boards' && (
                    deletedBoards.length === 0
                        ? <Empty label="沒有已刪除的白板" />
                        : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                {deletedBoards.map(board => (
                                    <div key={board.id} style={{
                                        background: panelBg, borderRadius: 10,
                                        border: `1px solid ${border}`,
                                        padding: '12px 16px',
                                        display: 'flex', alignItems: 'center', gap: 12,
                                    }}>
                                        <div style={{
                                            width: 48, height: 32, borderRadius: 6, flexShrink: 0,
                                            background: T.bgApp,
                                            border: `1px solid ${border}`,
                                            overflow: 'hidden',
                                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                                        }}>
                                            {board.thumbnail
                                                ? <img src={board.thumbnail} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" />
                                                : <span style={{ fontSize: 8, color: muted }}>□</span>
                                            }
                                        </div>
                                        <div style={{ flex: 1, minWidth: 0 }}>
                                            <div style={{ fontSize: 13, fontWeight: 600, color: text }}>{board.name}</div>
                                            <div style={{ fontSize: 11, color: muted, marginTop: 2 }}>
                                                {relativeTime(board.deletedAt!)} 刪除 · 剩 {daysLeft(board.deletedAt!)} 天
                                            </div>
                                        </div>
                                        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                                            <button
                                                onClick={() => handleRestoreBoardLocal(board.id)}
                                                style={{
                                                    padding: '6px 12px', borderRadius: 7,
                                                    border: `1px solid ${border}`,
                                                    background: 'transparent', cursor: 'pointer',
                                                    fontSize: 12, color: text,
                                                }}
                                                onMouseEnter={e => (e.currentTarget.style.background = hoverBg)}
                                                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                                            >
                                                ↩ 還原
                                            </button>
                                            {confirmingDeleteId === board.id ? (
                                                <div style={{ display: 'flex', gap: 4, animation: 'trashConfirmIn 0.15s ease' }}>
                                                    <button
                                                        onClick={() => { cancelConfirm(); handlePermanentDeleteBoardLocal(board.id) }}
                                                        style={{
                                                            padding: '6px 10px', borderRadius: 7, border: 'none',
                                                            background: '#dc2626', color: 'white',
                                                            cursor: 'pointer', fontSize: 12, fontWeight: 600,
                                                        }}
                                                    >確認刪除</button>
                                                    <button
                                                        onClick={cancelConfirm}
                                                        style={{
                                                            padding: '6px 8px', borderRadius: 7,
                                                            border: `1px solid ${border}`,
                                                            background: 'transparent', cursor: 'pointer',
                                                            fontSize: 12, color: muted,
                                                        }}
                                                    >取消</button>
                                                </div>
                                            ) : (
                                                <button
                                                    onClick={() => requestConfirm(board.id)}
                                                    style={{
                                                        padding: '6px 12px', borderRadius: 7,
                                                        border: 'none',
                                                        background: T.dangerBg,
                                                        cursor: 'pointer', fontSize: 12, color: T.dangerText,
                                                    }}
                                                >
                                                    永久刪除
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )
                )}
            </div>
        </FullscreenPanel>
    )
}

function Empty({ label }: { label: string }) {
    return (
        <div style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center',
            justifyContent: 'center', height: 240, gap: 12,
        }}>
            <span style={{ opacity: 0.4, color: T.textMuted, display: 'flex', transform: 'scale(2.5)' }}><Icon name="trash" size="md" /></span>
            <span style={{ fontSize: 14, color: T.textMuted }}>{label}</span>
        </div>
    )
}
