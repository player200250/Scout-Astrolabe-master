import type { ReactNode } from 'react'
import { T } from '../theme/tokens'

/**
 * A5(b)：側欄的兩個「區段」標題（功能／白板）。
 *
 * 與群組標題（最近使用／釘選／資料夾／未分類，見 BoardTabBar 的 CollapsibleHeader）刻意分成兩級：
 * 區段標題較大、較深、無收合箭頭。兩者若同樣式，堆在一起會讀成同一層。
 * 不做成可收合：功能區收起來就沒有導覽入口了，而白板清單是側欄存在的理由。
 */
export function SectionLabel({ children }: { children: ReactNode }) {
    return (
        <div style={{
            fontSize: 13, fontWeight: 700, color: T.textSecondary,
            padding: '10px 12px 4px', userSelect: 'none', flexShrink: 0,
        }}>{children}</div>
    )
}
