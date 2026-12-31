// src/components/inbox/InboxBoard.tsx
//
// 收件匣新版（開發 5 第一期）的外殼：舊的收件匣白板畫面完全拿掉，但資料照樣存在收件匣白板的 snapshot。
//
// 做法：照樣掛一個 tldraw editor 載入收件匣白板，只是畫布藏起來、所有 shape 都不畫
// （getShapeVisibility → hidden），畫面改由 InboxView 呈現。好處是讀寫、自動存檔、
// App 發來的事件（快速記、MCP、搬卡、垃圾桶還原）全部沿用白板那一套，不用另寫一份。
// 收件匣裡的手繪、箭頭、框也就原封不動留在 snapshot 裡（新畫面看不到）。

import { useContext, useEffect, useMemo, useState } from 'react'
import { Tldraw, EditorContext, getSnapshot, useEditor } from 'tldraw'
import type { Editor, TLEditorSnapshot, TLShapeId } from 'tldraw'
import type { BoardRecord } from '../../db'
import { CardShapeUtil, BoardsContext } from '../card-shape/CardShapeUtil'
import { CustomFrameShapeUtil } from '../CustomFrameShapeUtil'
import { BacklinksContext, useBacklinks } from '../../hooks/useBacklinks'
import { useBoardEditorEvents } from '../../hooks/useBoardEditorEvents'
import { useJumpToCard } from '../../hooks/useJumpToCard'
import { useBoardAutosave } from '../../hooks/useBoardAutosave'
import { loadBoardSnapshot } from '../../utils/loadBoardSnapshot'
import { sanitizeSnapshot } from '../../utils/snapshot'
import { onAppEvent } from '../../utils/appEvents'
import { useIsDark } from '../../theme/ThemeContext'
import { ErrorBoundary } from '../ErrorBoundary'
import { InboxView } from './InboxView'
import { findInboxArrowToRemove } from '../../utils/inboxArrowCleanup'
import { ensureDiskBackup } from '../../platform/backupFile'

const hideAll = () => 'hidden' as const

export interface InboxBoardProps {
    board: BoardRecord
    boards: BoardRecord[]
    assetUrls: object
    onSaveBoard: (snapshot: TLEditorSnapshot, thumbnail: string | null | undefined, boardId: string) => void
    onSwitchBoard: (id: string) => void
    jumpRef: React.MutableRefObject<((shapeId: string, x: number, y: number) => void) | null>
    sidebarWidth: number
    onMoveCards: (shapeIds: string[], targetBoardId: string, sourceBoardId?: string, live?: Record<string, unknown>) => number
    onRestoreTrashedCard: (shapeId: string, boardId: string | null) => Promise<{ boardId: string; boardName: string } | string>
    onCardTrashed?: () => void
    recentlyTrashedShapeIds: React.MutableRefObject<Set<string>>
}

export function InboxBoard(props: InboxBoardProps) {
    const { board, boards, assetUrls, sidebarWidth } = props
    const [editor, setEditor] = useState<Editor | null>(null)
    const isDark = useIsDark()
    const { forwardLinks, backlinks, cardIndex } = useBacklinks(boards)
    const backlinksValue = useMemo(() => ({
        forwardLinks, backlinks, cardIndex,
        boardNames: boards.filter(b => !b.isHome).map(b => b.name),
        currentBoardName: board.name,
    }), [forwardLinks, backlinks, cardIndex, boards, board.name])
    const boardInfos = useMemo(() => boards.map(b => ({ id: b.id, name: b.name, thumbnail: b.thumbnail })), [boards])

    useEffect(() => {
        editor?.user.updateUserPreferences({ colorScheme: isDark ? 'dark' : 'light' })
    }, [editor, isDark])

    return (
        <ErrorBoundary name="收件匣">
            <div style={{ position: 'fixed', top: 0, left: 0, right: sidebarWidth, bottom: 0, transition: 'right 0.2s cubic-bezier(0.4,0,0.2,1)' }}>
                <BacklinksContext.Provider value={backlinksValue}>
                    <BoardsContext.Provider value={boardInfos}>
                        {/* 藏起來的畫布：只拿它的 editor，不給人看、不接滑鼠 */}
                        <div aria-hidden style={{ position: 'absolute', inset: 0, visibility: 'hidden', pointerEvents: 'none' }}>
                            <Tldraw hideUi autoFocus={false} assetUrls={assetUrls} shapeUtils={[CardShapeUtil, CustomFrameShapeUtil]} getShapeVisibility={hideAll} onMount={setEditor}>
                                <InboxEditorBridge {...props} />
                            </Tldraw>
                        </div>
                        {editor && (
                            <EditorContext.Provider value={editor}>
                                <InboxView
                                    editor={editor}
                                    boards={boards}
                                    inboxBoardId={board.id}
                                    inboxBoardName={board.name}
                                    onMoveCards={props.onMoveCards}
                                    onRestoreTrashedCard={props.onRestoreTrashedCard}
                                    onCardTrashed={props.onCardTrashed}
                                    recentlyTrashedShapeIds={props.recentlyTrashedShapeIds}
                                    jumpRef={props.jumpRef}
                                />
                            </EditorContext.Provider>
                        )}
                    </BoardsContext.Provider>
                </BacklinksContext.Provider>
            </div>
        </ErrorBoundary>
    )
}

/** 掛在 <Tldraw> 裡：載入 snapshot、自動存檔、接 App 事件（同 WhiteboardTools 那一份） */
function InboxEditorBridge({ board, boards, onSaveBoard, onSwitchBoard, jumpRef, recentlyTrashedShapeIds }: InboxBoardProps) {
    const editor = useEditor()
    const [loaded, setLoaded] = useState(false)
    useEffect(() => {
        if (!editor || loaded) return
        // 載入後清掉復原紀錄（同白板）
        if (board.snapshot) loadBoardSnapshot(editor, sanitizeSnapshot(board.snapshot))
        setLoaded(true)
        void removeInboxArrowOnce(editor)
        // 只在掛載時載入一次（同 WhiteboardTools 的 initialized）
    }, [editor, board, loaded])

    useBoardEditorEvents(editor, board.id, true, recentlyTrashedShapeIds)
    const { cardIndex } = useContext(BacklinksContext)
    useJumpToCard(boards, cardIndex, board.id, onSwitchBoard, jumpRef)

    // 收件匣裡的白板卡：點了切到那塊白板
    useEffect(() => onAppEvent('board-card-enter', ({ linkedBoardId }) => { if (linkedBoardId) onSwitchBoard(linkedBoardId) }), [onSwitchBoard])

    // 收件匣沒有縮圖要更新（側邊欄不顯示收件匣縮圖）：thumbnail 回 undefined＝保留現有
    useBoardAutosave({
        store: editor?.store,
        boardId: board.id,
        getSnapshot: () => getSnapshot(editor.store) as TLEditorSnapshot,
        onSave: onSaveBoard,
        getThumbnail: async () => undefined,
    })
    return null
}


/** 使用者 2026-12-26 決定刪掉收件匣裡唯一的箭頭；條件見 utils/inboxArrowCleanup.ts。先備份，備份不成就不刪 */
async function removeInboxArrowOnce(editor: Editor) {
    const records = () => editor.store.allRecords() as unknown as Parameters<typeof findInboxArrowToRemove>[0]
    const check = findInboxArrowToRemove(records())
    if (!check.ok) {
        if (check.reason !== 'none') console.warn('[inbox] 箭頭沒刪：', check.reason)
        return
    }
    if (!(await ensureDiskBackup())) { console.warn('[inbox] 箭頭沒刪：硬碟備份沒寫成'); return }
    // 備份期間資料可能變了：再查一次
    const again = findInboxArrowToRemove(records())
    if (!again.ok) return
    const cardsBefore = editor.getCurrentPageShapes().filter(s => s.type === 'card').length
    editor.deleteShapes([again.arrowId as TLShapeId])
    const cardsAfter = editor.getCurrentPageShapes().filter(s => s.type === 'card').length
    console.info(`[inbox] 已刪除收件匣的箭頭 ${again.arrowId}（卡片 ${cardsBefore} → ${cardsAfter}）`)
}
