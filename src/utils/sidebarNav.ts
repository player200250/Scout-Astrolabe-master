// src/utils/sidebarNav.ts — 側邊欄功能區「常駐＋更多」的判斷（純函式，方便測試）
//
// 使用者拍板（2026-12-16）：常駐的列在上面，其餘收進「更多」原地展開。順序固定照 NAV_IDS，不做拖曳。

/** 功能區的固定順序。釘選清單只決定「在上面還是在更多裡」，不影響順序。 */
export const NAV_IDS = [
    'home', 'inbox', 'cardLibrary', 'taskCenter', 'reviewCenter',
    'knowledgeGraph', 'pomodoro', 'desktop', 'trash',
] as const
export type NavId = typeof NAV_IDS[number]

export const DEFAULT_PINNED: NavId[] = ['home', 'inbox', 'taskCenter', 'reviewCenter']

export const PINNED_KEY = 'sidebar-pinned'
export const MORE_OPEN_KEY = 'sidebar-more-open'

const inOrder = (ids: readonly unknown[]): NavId[] => NAV_IDS.filter(id => ids.includes(id))

/** 讀壞掉的設定時回到預設；認不得的 id 忽略。空陣列是合法的（使用者全部取消釘選）。 */
export function parsePinned(raw: string | null): NavId[] {
    if (raw === null) return DEFAULT_PINNED
    try {
        const v: unknown = JSON.parse(raw)
        return Array.isArray(v) ? inOrder(v) : DEFAULT_PINNED
    } catch { return DEFAULT_PINNED }
}

export function togglePinned(pinned: NavId[], id: NavId): NavId[] {
    return pinned.includes(id) ? pinned.filter(x => x !== id) : inOrder([...pinned, id])
}

export type BadgeTone = 'red' | 'orange' | 'gray'

export interface NavEntry {
    id: NavId
    label: string
    isActive: boolean
    badge?: { count: number; tone: BadgeTone }
    /** 徽章放不下的短文字（番茄鐘的「專注 24:31」） */
    note?: string
    /** 暫停中：短文字改灰色 */
    notePaused?: boolean
}

export interface NavLayout<E extends NavEntry> {
    /** 常駐區（含臨時出現的番茄鐘） */
    top: E[]
    /** 收在「更多」裡的；空＝不顯示「更多」那行 */
    more: E[]
    /** 「更多」收著時，正開著的功能在裡面：那行要變成選中、寫出名稱 */
    hiddenActive: E | null
    /** 「更多」收著時裡面有急的項目：那行只顯示一個這個顏色的圓點（紅優先、再橘，灰的不冒） */
    hiddenTone: 'red' | 'orange' | null
}

export function layoutNav<E extends NavEntry>(items: E[], pinned: NavId[], moreOpen: boolean): NavLayout<E> {
    const top = items.filter(i => pinned.includes(i.id))
    const more = items.filter(i => !pinned.includes(i.id))
    if (moreOpen) return { top, more, hiddenActive: null, hiddenTone: null }

    // 番茄鐘計時中又收在「更多」裡：暫時排到常駐區最後一行
    const timer = more.find(i => i.id === 'pomodoro' && i.note)
    const hidden = more.filter(i => i !== timer)
    return {
        top: timer ? [...top, timer] : top,
        more,
        // Scout Desktop 是獨立視窗，開著不算，不然會一直亮
        hiddenActive: hidden.find(i => i.isActive && i.id !== 'desktop') ?? null,
        hiddenTone: (['red', 'orange'] as const).find(tone => hidden.some(i => i.badge?.tone === tone)) ?? null,
    }
}
