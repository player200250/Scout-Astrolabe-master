// src/hooks/useJumpToCard.ts
//
// 接 `jump-to-card` 事件（[[連結]]、搜尋結果、反向連結…）：同板就跳過去，別板先切板再跳，
// 日誌板改開復盤中心。原本寫在 WhiteboardTools；收件匣新版（開發 5）不畫白板，也要接，抽出來共用。

import { useEffect } from 'react'
import type React from 'react'
import type { BoardRecord } from '../db'
import { onAppEvent, emitAppEvent } from '../utils/appEvents'
import { resolveLinkTarget } from '../utils/cardLinks'
import { reviewTargetFor } from '../utils/journalCards'
import { JUMP_DELAY_MS } from '../constants'
import type { BacklinksContextValue } from './useBacklinks'

export function useJumpToCard(
    boards: BoardRecord[],
    cardIndex: BacklinksContextValue['cardIndex'],
    boardId: string,
    onSwitchBoard: (id: string) => void,
    jumpRef: React.MutableRefObject<((shapeId: string, x: number, y: number) => void) | null>,
): void {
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

            if (!toBoardId || toBoardId === boardId) {
                jumpRef.current?.(toShapeId, toX ?? 0, toY ?? 0)
            } else {
                onSwitchBoard(toBoardId)
                setTimeout(() => jumpRef.current?.(toShapeId, toX ?? 0, toY ?? 0), JUMP_DELAY_MS)
            }
        })
    }, [boards, cardIndex, boardId, onSwitchBoard, jumpRef])
}
