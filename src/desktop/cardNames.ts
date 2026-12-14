// src/desktop/cardNames.ts — 排列模式裡顯示的卡片名稱
import type { DesktopCardId } from '../utils/desktopLayout'

export const DESKTOP_CARD_NAMES: Record<DesktopCardId, string> = {
    'clock': '時鐘與日記',
    'tasks': '今日任務',
    'recent-boards': '最近白板',
    'quick-note': '快速筆記',
    'upcoming': '7 天內到期',
    'backup': '資料安全',
}
