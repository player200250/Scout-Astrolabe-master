// @vitest-environment jsdom
// 側邊欄精簡：常駐 4 項＋「更多」（規格 2026-12-16 的測試段）
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { SidebarNav, type SidebarNavItem } from './SidebarNav'
import { useSidebarNav } from '../hooks/useSidebarNav'
import { NAV_IDS, DEFAULT_PINNED, parsePinned, togglePinned, type NavId } from '../utils/sidebarNav'

afterEach(() => { cleanup(); localStorage.clear() })

const LABEL: Record<NavId, string> = {
    home: '主頁', inbox: '收件匣', cardLibrary: '卡片庫', taskCenter: '任務中心', reviewCenter: '復盤中心',
    knowledgeGraph: '知識圖譜', pomodoro: '番茄鐘', desktop: 'Scout Desktop', trash: '垃圾桶',
}
type Over = Partial<Record<NavId, Partial<SidebarNavItem>>>
const onCustomize = vi.fn()

function Host({ over = {}, collapsed = false }: { over?: Over; collapsed?: boolean }) {
    const nav = useSidebarNav()
    const items = NAV_IDS.map(id => ({
        id, icon: 'home', label: LABEL[id], title: LABEL[id], onClick: vi.fn(), isActive: false, ...over[id],
    } as SidebarNavItem))
    return <SidebarNav items={items} collapsed={collapsed} sidebarWidth={220} pinned={nav.pinned} moreOpen={nav.moreOpen}
        onTogglePin={nav.onTogglePin} onToggleMore={nav.onToggleMore} onCustomize={onCustomize} />
}
const rows = () => within(screen.getByTestId('sidebar-nav')).getAllByRole('button').map(b => b.textContent)
const more = () => screen.getByText(/^更多/).closest('button')!
const menu = (label: string, item: string) => {
    fireEvent.contextMenu(screen.getByText(label))
    fireEvent.click(screen.getByRole('menuitem', { name: item }))
}

describe('SidebarNav 展開', () => {
    it('預設：4 項常駐，「更多」收著、右邊寫 5；展開出現 5 項並記住', () => {
        render(<Host />)
        expect(rows()).toEqual(['主頁', '收件匣', '任務中心', '復盤中心', '更多5'])
        fireEvent.click(more())
        expect(rows()).toEqual(['主頁', '收件匣', '任務中心', '復盤中心', '更多5', '卡片庫', '知識圖譜', '番茄鐘', 'Scout Desktop', '垃圾桶'])
        cleanup(); render(<Host />)
        expect(rows()).toHaveLength(10)
    })

    it('右鍵釘選：照固定順序插入、重開保留；再取消釘選就回去', () => {
        localStorage.setItem('sidebar-more-open', 'true')
        render(<Host />)
        menu('知識圖譜', '釘在上方（常駐）')
        expect(rows().slice(0, 6)).toEqual(['主頁', '收件匣', '任務中心', '復盤中心', '知識圖譜', '更多4'])
        cleanup(); render(<Host />)
        menu('知識圖譜', '取消釘選')
        expect(rows().slice(0, 5)).toEqual(['主頁', '收件匣', '任務中心', '復盤中心', '更多5'])
        menu('主頁', '自訂側邊欄…')
        expect(onCustomize).toHaveBeenCalledTimes(1)
    })

    it('全部釘選時沒有「更多」', () => {
        localStorage.setItem('sidebar-pinned', JSON.stringify(NAV_IDS))
        render(<Host />)
        expect(screen.queryByText(/^更多/)).toBeNull()
        expect(rows()).toHaveLength(9)
    })

    it('番茄鐘計時中：收著時多一行在最後，展開時不重複，停掉就消失', () => {
        const { rerender } = render(<Host over={{ pomodoro: { note: '專注 24:31' } }} />)
        expect(rows()).toEqual(['主頁', '收件匣', '任務中心', '復盤中心', '番茄鐘專注 24:31', '更多5'])
        fireEvent.click(more())
        expect(screen.getAllByText('番茄鐘')).toHaveLength(1)
        fireEvent.click(more())
        rerender(<Host />)
        expect(screen.queryByText('番茄鐘')).toBeNull()
    })

    it('開著的功能收在「更多」裡：寫出名稱；展開就還原；Scout Desktop 不算', () => {
        const { rerender } = render(<Host over={{ cardLibrary: { isActive: true } }} />)
        expect(more().textContent).toBe('更多 · 卡片庫5')
        expect(more().getAttribute('aria-current')).toBe('page')
        fireEvent.click(more())
        expect(more().textContent).toBe('更多5')
        fireEvent.click(more())
        rerender(<Host over={{ desktop: { isActive: true } }} />)
        expect(more().textContent).toBe('更多5')
    })

    it('收著急的項目：只顯示一個圓點、不寫數字（紅優先於橘），灰的不冒；展開後改回項數', () => {
        localStorage.setItem('sidebar-pinned', '["home"]')
        const { rerender } = render(<Host over={{ inbox: { badge: { count: 2, tone: 'orange' } }, taskCenter: { badge: { count: 7, tone: 'red' } }, trash: { badge: { count: 3, tone: 'gray' } } }} />)
        expect(more().textContent).toBe('更多')
        expect(screen.getAllByTestId('urgent-dot')).toHaveLength(1)
        expect(screen.getByTestId('urgent-dot').style.background).toBe('var(--badge-red)')
        fireEvent.click(more())
        expect(more().textContent).toBe('更多8')
        expect(screen.queryByTestId('urgent-dot')).toBeNull()
        fireEvent.click(more())
        rerender(<Host over={{ trash: { badge: { count: 3, tone: 'gray' } } }} />)
        expect(more().textContent).toBe('更多8')
    })
})

describe('SidebarNav 收合', () => {
    it('常駐圖示＋箭頭鈕；按了原地展開其餘，跟展開版共用狀態；計時顯示圓點', () => {
        render(<Host collapsed over={{ pomodoro: { note: '專注 24:31' } }} />)
        const titles = () => within(screen.getByTestId('sidebar-nav')).getAllByRole('button').map(b => b.title)
        expect(titles()).toEqual(['主頁', '收件匣', '任務中心', '復盤中心', '番茄鐘', '展開「更多」（5 項）'])
        expect(screen.getAllByTestId('timer-dot')).toHaveLength(1)
        fireEvent.click(screen.getByTitle('展開「更多」（5 項）'))
        expect(titles()).toHaveLength(10)
        expect(localStorage.getItem('sidebar-more-open')).toBe('true')
    })

    it('右鍵也能釘選、開自訂；收著兩個紅徽章時「更多」只有一個紅點', () => {
        localStorage.setItem('sidebar-more-open', 'true')
        const red = { badge: { count: 5, tone: 'red' as const } }
        render(<Host collapsed over={{ inbox: red, taskCenter: red }} />)
        const pick = (title: string, item: string) => {
            fireEvent.contextMenu(screen.getByTitle(title))
            fireEvent.click(screen.getByRole('menuitem', { name: item }))
        }
        pick('知識圖譜', '釘在上方（常駐）')
        expect(JSON.parse(localStorage.getItem('sidebar-pinned')!)).toContain('knowledgeGraph')
        pick('收件匣', '取消釘選')
        pick('任務中心', '取消釘選')
        fireEvent.click(screen.getByTitle('收起「更多」'))
        expect(screen.getAllByTestId('urgent-dot')).toHaveLength(1)
        onCustomize.mockClear()
        pick('主頁', '自訂側邊欄…')
        expect(onCustomize).toHaveBeenCalledTimes(1)
    })
})

describe('sidebarNav 設定讀寫', () => {
    it('沒設定或壞掉 → 預設；認不得的忽略；空陣列照收；順序固定', () => {
        expect(parsePinned(null)).toEqual(DEFAULT_PINNED)
        expect(parsePinned('{oops')).toEqual(DEFAULT_PINNED)
        expect(parsePinned('["trash","x","home"]')).toEqual(['home', 'trash'])
        expect(parsePinned('[]')).toEqual([])
        expect(togglePinned(['home', 'trash'], 'inbox')).toEqual(['home', 'inbox', 'trash'])
    })
})
