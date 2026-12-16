import { useState, useCallback } from 'react'
import { MORE_OPEN_KEY, PINNED_KEY, parsePinned, togglePinned, type NavId } from '../utils/sidebarNav'

const read = (key: string) => { try { return localStorage.getItem(key) } catch { return null } }
const write = (key: string, value: string) => { try { localStorage.setItem(key, value) } catch { /* empty */ } }

/** 側邊欄常駐項目與「更多」的開合，都記在 localStorage。側邊欄和設定頁共用同一份。 */
export function useSidebarNav() {
    const [pinned, setPinned] = useState<NavId[]>(() => parsePinned(read(PINNED_KEY)))
    const [moreOpen, setMoreOpen] = useState(() => read(MORE_OPEN_KEY) === 'true')

    const onTogglePin = useCallback((id: NavId) => {
        setPinned(prev => {
            const next = togglePinned(prev, id)
            write(PINNED_KEY, JSON.stringify(next))
            return next
        })
    }, [])

    const onToggleMore = useCallback(() => {
        setMoreOpen(prev => {
            write(MORE_OPEN_KEY, String(!prev))
            return !prev
        })
    }, [])

    return { pinned, moreOpen, onTogglePin, onToggleMore }
}
