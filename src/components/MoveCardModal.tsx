import { useEffect } from 'react'
import type { BoardRecord } from '../db'
import { isRasterThumbnail } from '../utils/boardDb'
import { Z_MODAL_BACKDROP, Z_MODAL } from '../constants'
import { T } from '../theme/tokens'

interface MoveCardModalProps {
    boards: BoardRecord[]
    onSelect: (targetBoardId: string) => void
    onClose: () => void
    /** 排除的板（通常是來源板，避免移到自己） */
    excludeBoardId?: string
    /** 收件匣用：字放大（收件匣裡最小 14px，規格 2026-12-26） */
    large?: boolean
}

export function MoveCardModal({ boards, onSelect, onClose, excludeBoardId, large }: MoveCardModalProps) {
    const fs = large ? { title: 18, item: 16, button: 16 } : { title: 14, item: 13, button: 13 }
    const targets = boards.filter(b => !b.isHome && !b.isInbox && b.status !== 'archived' && b.id !== excludeBoardId)

    const bg = T.bgPanel
    const textColor = T.textPrimary
    const borderColor = T.borderLight
    const hoverBg = T.bgHover
    const thumbBg = T.bgHover
    const thumbBorder = T.borderLight
    const mutedColor = T.textMuted

    useEffect(() => {
        const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
        window.addEventListener('keydown', h)
        return () => window.removeEventListener('keydown', h)
    }, [onClose])

    return (
        <>
            <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.3)', zIndex: Z_MODAL_BACKDROP }} />
            <div style={{
                position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%,-50%)',
                background: bg, borderRadius: 12, width: large ? 380 : 300, maxHeight: '60vh',
                boxShadow: '0 12px 40px rgba(0,0,0,0.2)', zIndex: Z_MODAL,
                display: 'flex', flexDirection: 'column', overflow: 'hidden',
                border: `1px solid ${borderColor}`,
            }}>
                <div style={{ padding: '13px 16px', borderBottom: `1px solid ${borderColor}`, fontSize: fs.title, fontWeight: 600, color: textColor, flexShrink: 0 }}>
                    📦 移到白板
                </div>
                <div style={{ overflowY: 'auto', padding: '4px 0' }}>
                    {targets.length === 0 ? (
                        <div style={{ padding: '20px', fontSize: fs.item, color: mutedColor, textAlign: 'center' }}>尚無可移動的白板</div>
                    ) : targets.map(b => (
                        <div
                            key={b.id}
                            onClick={() => { onSelect(b.id); onClose() }}
                            style={{ padding: large ? '12px 16px' : '9px 16px', fontSize: fs.item, cursor: 'pointer', color: textColor, display: 'flex', alignItems: 'center', gap: 8 }}
                            onMouseEnter={e => (e.currentTarget.style.background = hoverBg)}
                            onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                        >
                            {isRasterThumbnail(b.thumbnail)
                                ? <img src={b.thumbnail} style={{ width: 24, height: 16, objectFit: 'cover', borderRadius: 3, flexShrink: 0, border: `1px solid ${thumbBorder}` }} alt="" />
                                : <div style={{ width: 24, height: 16, borderRadius: 3, background: thumbBg, border: `1px solid ${thumbBorder}`, flexShrink: 0 }} />
                            }
                            {b.name}
                        </div>
                    ))}
                </div>
                <div style={{ padding: '8px 16px', borderTop: `1px solid ${borderColor}`, flexShrink: 0 }}>
                    <button onClick={onClose} style={{ width: '100%', padding: '7px', borderRadius: 8, border: `1px solid ${borderColor}`, cursor: 'pointer', fontSize: fs.button, background: 'transparent', color: textColor }}>取消</button>
                </div>
            </div>
        </>
    )
}
