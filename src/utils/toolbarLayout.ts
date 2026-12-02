// src/utils/toolbarLayout.ts — 白板下方工具列的收合計算（純函式，方便測）

/**
 * 下方工具列：放不下的按鈕收進「⋯ 更多」。
 * order＝顯示順序；hideOrder＝寬度不夠時先收哪幾顆（沒列在裡面的永遠留在列上）。
 * 回傳留在列上的 key（保持原順序）與收進「更多」的 key（也保持原順序）。
 */
export function planToolbar(
    order: string[],
    hideOrder: string[],
    available: number,
    opts: { slot: number; fixed: number; more: number },
): { visible: string[]; overflow: string[] } {
    const fits = (n: number, needMore: boolean) => opts.fixed + n * opts.slot + (needMore ? opts.more : 0) <= available
    if (fits(order.length, false)) return { visible: order, overflow: [] }
    const hidden = new Set<string>()
    for (const key of hideOrder) {
        if (!order.includes(key)) continue
        hidden.add(key)
        if (fits(order.length - hidden.size, true)) break
    }
    return {
        visible: order.filter(k => !hidden.has(k)),
        overflow: order.filter(k => hidden.has(k)),
    }
}
