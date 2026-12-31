// src/hooks/useBoardEditorEvents.ts
//
// 一塊白板的 tldraw editor 要接的 App 事件（收件匣快速記、搬卡、垃圾桶還原、編輯器外改屬性…）與卡片活動時間。
// 原本都寫在 WhiteboardTools；收件匣新版（開發 5）不畫白板、但背後還是同一個 editor，
// 抽出來讓兩邊共用，行為不變。

import { useEffect } from 'react'
import type React from 'react'
import type { Editor, JsonObject, TLShapeId } from 'tldraw'
import { db } from '../db'
import { emitAppEvent, onAppEvent } from '../utils/appEvents'
import { useCardActivityStamps } from './useCardActivityStamps'
import type { TLCardShape } from '../components/card-shape/type/CardShape'

function isCardShape(s: { type: string }): s is TLCardShape {
    return s.type === 'card'
}

export function useBoardEditorEvents(
    editor: Editor,
    boardId: string,
    isInboxBoard: boolean,
    recentlyTrashedShapeIds: React.MutableRefObject<Set<string>>,
): void {
    useCardActivityStamps(editor)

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
        return onAppEvent('delete-shape-from-editor', ({ shapeId, boardId: targetBoardId, clearHistory }) => {
            if (targetBoardId && targetBoardId !== boardId) return
            if (!editor) return
            editor.deleteShapes([shapeId as TLShapeId])
            // 卡已經搬到別塊板：留著復原紀錄的話 Ctrl+Z 會把它叫回來，兩塊板各一份
            if (clearHistory) editor.clearHistory()
        })
    }, [editor, boardId])

    // 卡片送進本板的暫存區（本板正開著）：即時建出來，暫存區面板就會列出它們
    useEffect(() => {
        return onAppEvent('add-staged-shapes-to-editor', ({ boardId: targetBoardId, shapes, clearHistory }) => {
            if (targetBoardId !== boardId) return
            const fresh = (shapes as { id: string }[]).filter(s => !editor.getShape(s.id as TLShapeId))
            if (fresh.length) editor.createShapes(fresh as Parameters<typeof editor.createShapes>[0])
            // 來源板已經刪掉了：Ctrl+Z 撤掉這次建立的話，卡兩邊都沒有
            if (clearHistory) editor.clearHistory()
        })
    }, [editor, boardId])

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
        return onAppEvent('permanent-delete-shape', ({ shapeId, boardId: targetBoardId }) => {
            if (targetBoardId !== boardId) return
            recentlyTrashedShapeIds.current.delete(shapeId)
            editor.clearHistory()
        })
    }, [editor, boardId, recentlyTrashedShapeIds])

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
            if (targetBoardId !== boardId) return
            if (!shapeData || typeof shapeData !== 'object') return
            try {
                editor.createShape(shapeData as Parameters<typeof editor.createShape>[0])
                if (clearHistory) editor.clearHistory()
            } catch {
                // shape may have changed format; skip silently
            }
        })
    }, [editor, boardId])

    useEffect(() => {
        return onAppEvent('quick-capture-card', ({ text, x, y, shapeId, boardId: targetBoardId, h, kind, meta }) => {
            // 指定了白板就只認那塊（MCP 建待辦卡到任一板）；沒指定＝收件匣
            if (targetBoardId ? targetBoardId !== boardId : !isInboxBoard) return
            editor.createShape({
                id: shapeId as TLShapeId,
                type: 'card', x, y,
                // 帶 snapshot 那份 meta（例如 MCP 記的 source），editor 建的卡才會跟存檔一致
                ...(meta ? { meta: meta as JsonObject } : {}),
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
    }, [editor, isInboxBoard, boardId])
}
