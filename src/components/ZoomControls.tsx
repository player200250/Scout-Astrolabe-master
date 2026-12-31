// src/components/ZoomControls.tsx
// 白板右下角的縮放按鈕：－ 100% ＋｜看全部

import { useEffect } from 'react'
import { useEditor, useValue } from 'tldraw'
import { limitZoom, zoomStep, zoomToCards, MIN_ZOOM, ZOOM_STEPS } from '../utils/boardZoom'
import { T } from '../theme/tokens'

const btn: React.CSSProperties = {
    height: 40, minWidth: 40, padding: '0 10px', border: 'none', borderRadius: 8, background: 'transparent',
    color: T.textPrimary, fontSize: 16, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap',
}

function Btn({ label, title, onClick, disabled, width }: { label: string; title: string; onClick: () => void; disabled?: boolean; width?: number }) {
    return (
        <button type="button" title={title} aria-label={title} disabled={disabled}
            onMouseDown={e => e.preventDefault() /* 不搶焦點，按完快捷鍵照樣能用 */}
            onClick={onClick}
            onMouseEnter={e => { e.currentTarget.style.background = T.bgHover }}
            onMouseLeave={e => { e.currentTarget.style.background = 'transparent' }}
            style={{ ...btn, width, opacity: disabled ? 0.4 : 1 }}>{label}</button>
    )
}

export function ZoomControls({ stagingWidth }: { stagingWidth: number }) {
    const editor = useEditor()
    const zoom = useValue('zoom', () => editor.getCamera().z, [editor])
    const idle = useValue('camera idle', () => editor.getCameraState() === 'idle', [editor])
    // 移動中不改（「看全部」的動畫會從大縮到小）
    useEffect(() => { if (idle) limitZoom(editor, zoom) }, [editor, zoom, idle])
    return (
        // 下方要讓出工具列與 tldraw 標誌的位置
        <div data-zoom-controls style={{
            position: 'absolute', right: 10, bottom: 76, zIndex: 100, pointerEvents: 'auto',
            display: 'flex', alignItems: 'center', padding: 3, borderRadius: 12,
            background: T.bgPanel, border: `1px solid ${T.borderLight}`, boxShadow: T.shadowSm,
        }}>
            <Btn label="－" title="縮小（Ctrl+-）" onClick={() => zoomStep(editor, -1)} disabled={zoom <= MIN_ZOOM} />
            <Btn label={`${Math.round(zoom * 100)}%`} title="回到 100%（Ctrl+0）" width={68}
                onClick={() => editor.resetZoom(editor.getViewportScreenCenter(), { animation: { duration: 200 } })} />
            <Btn label="＋" title="放大（Ctrl++）" onClick={() => zoomStep(editor, 1)} disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]} />
            <div style={{ width: 1, height: 22, background: T.borderLight, margin: '0 3px' }} />
            <Btn label="看全部" title="看全部卡片（沒選取卡片時按 Ctrl+Shift+F）" onClick={() => zoomToCards(editor, stagingWidth)} />
        </div>
    )
}
