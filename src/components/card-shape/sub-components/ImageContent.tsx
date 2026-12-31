import { useState } from 'react'
import type { Editor } from '@tldraw/editor'
import type { TLCardShape } from '../type/CardShape'
import { emitAppEvent } from '../../../utils/appEvents'
import { T } from '../../../theme/tokens'
import * as imageStore from '../../../platform/imageStore'

interface ImageContentProps {
    editor: Editor
    shape: TLCardShape
}

const btnStyle: React.CSSProperties = {
    width: 28,
    height: 28,
    borderRadius: 6,
    border: 'none',
    background: 'rgba(0,0,0,0.55)',
    color: '#fff',
    fontSize: 14,
    lineHeight: 1,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    pointerEvents: 'auto',
    flexShrink: 0,
    backdropFilter: 'blur(2px)',
}

export function ImageContent({ editor, shape }: ImageContentProps) {
    const p = shape.props

    // 有 storedName 走 astro-img:// protocol（省記憶體），否則 fallback 舊 base64
    const src = imageStore.getImageSrc(p)
    const [failedSrc, setFailedSrc] = useState<string | null>(null)
    const missing = !src || failedSrc === src

    const stop = (e: React.PointerEvent) => e.stopPropagation()

    const handleDownload = async (e: React.MouseEvent) => {
        e.stopPropagation()
        if (!src) return
        const link = document.createElement('a')
        if (p.storedName) {
            try {
                const res = await fetch(src)
                const blob = await res.blob()
                const objUrl = URL.createObjectURL(blob)
                link.href = objUrl
                link.download = p.storedName
                link.click()
                setTimeout(() => URL.revokeObjectURL(objUrl), 10000)
                return
            } catch { /* fall through to direct src */ }
        }
        link.href = src
        link.download = 'image.jpg'
        link.click()
    }

    const handleOpenTab = (e: React.MouseEvent) => {
        e.stopPropagation()
        void imageStore.openImageExternally(p)
    }

    const handleDelete = (e: React.MouseEvent) => {
        e.stopPropagation()
        emitAppEvent('trash-cards', { shapeIds: [shape.id] }) // 由白板接手，跟按 Delete 一樣先進垃圾桶
    }

    const handleOpenPreview = (e: React.PointerEvent) => {
        e.stopPropagation()
        // 跟雙擊圖片開同一個預覽（Esc 才關得掉），見 CardShapeUtil
        editor.updateShape({ id: shape.id, type: 'card', props: { preview: true } })
    }

    return (
        <div style={{ width: '100%', height: '100%', overflow: 'hidden', position: 'relative', pointerEvents: 'none' }}>
            {missing ? (
                <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, color: T.textSecondary }}>
                    找不到圖片檔
                </div>
            ) : <img
                src={src}
                alt=""
                onError={() => setFailedSrc(src)}
                loading="lazy"
                draggable={false}
                style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    display: 'block',
                    borderRadius: 'inherit',
                    pointerEvents: 'none',
                    userSelect: 'none',
                }}
            />}
            <div style={{
                position: 'absolute',
                top: 6,
                right: 6,
                display: 'flex',
                gap: 4,
                pointerEvents: 'auto',
            }}>
                {!missing && <><button
                    title="全螢幕預覽"
                    style={btnStyle}
                    onPointerDown={handleOpenPreview}
                >⛶</button>
                <button
                    title="下載圖片"
                    style={btnStyle}
                    onPointerDown={stop}
                    onClick={handleDownload}
                >⬇</button>
                <button
                    title="用看圖程式開啟"
                    style={btnStyle}
                    onPointerDown={stop}
                    onClick={handleOpenTab}
                >↗</button></>}
                <button
                    title="刪除卡片"
                    style={btnStyle}
                    onPointerDown={stop}
                    onClick={handleDelete}
                >✕</button>
            </div>
        </div>
    )
}
