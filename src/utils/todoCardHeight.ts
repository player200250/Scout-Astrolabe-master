// src/utils/todoCardHeight.ts — 白板待辦卡依內容自動長高的計算（TodoContent 的 useAutoGrowHeight 用）

/** 自動長高的上限：防止量測異常時無限長高 */
const AUTO_GROW_MAX_H = 6000

/** 內容比可視區高多少就長高多少；不夠高才長、不縮。回傳 null＝不用改 */
export function grownHeight(contentH: number, viewportH: number, currentH: number): number | null {
    if (viewportH <= 0) return null // 被剔除（畫面外）或還沒排版
    const overflow = Math.ceil(contentH - viewportH)
    if (overflow <= 1) return null
    const next = Math.min(AUTO_GROW_MAX_H, currentH + overflow)
    return next > currentH ? next : null
}

/**
 * 離開編輯時收回：編輯中多出的新增列、窄欄位撐高的部分要退掉，
 * 但不低於進入編輯前的高度（手動拉高的保留）。回傳 null＝不用改
 */
export function shrunkHeight(contentH: number, viewportH: number, currentH: number, floorH: number): number | null {
    if (viewportH <= 0) return null
    const slack = Math.floor(viewportH - contentH)
    if (slack <= 1) return null
    const next = Math.max(floorH, currentH - slack)
    return next < currentH ? next : null
}
