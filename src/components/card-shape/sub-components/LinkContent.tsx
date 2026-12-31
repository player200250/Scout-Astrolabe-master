import { useMemo, useCallback, useState, useRef, useEffect } from 'react'
import { Editor } from 'tldraw'
import type { TLCardShape, TLCardProps } from '../type/CardShape'
import { fetchLinkMeta, normalizeUrl, type EmbedData } from '../utils/embedUtils'
import { openLink as openLinkExternal } from '../../../platform/linkOpener'

interface LinkContentProps {
    editor: Editor
    shape: TLCardShape
    isEditing: boolean
    exitEdit: () => void
    getEmbedData: (url: string) => EmbedData
    /** 深色模式用深底（收件匣 2026-12-26、白板 2026-12-31 起：白底刺眼） */
    dark?: boolean
    /** 收件匣詳情：高度跟著內容、縮圖完整顯示、不顯示雙擊提示 */
    inInbox?: boolean
}

const LIGHT = { card: '#ffffff', visual: '#f1f3f5', placeholder: '#f5f7fa', host: '#007aff', title: '#1a1a1a', desc: '#666', inputBorder: '#333', inputBg: undefined as string | undefined, inputText: undefined as string | undefined, divider: 'rgba(0,0,0,0.05)' }
const DARK = { card: '#172135', visual: '#1e293b', placeholder: '#1e293b', host: '#93c5fd', title: '#e2e8f0', desc: '#a3b1c6', inputBorder: '#2b384e', inputBg: '#0f172a', inputText: '#e2e8f0', divider: '#2b384e' }

export const LinkContent = ({ editor, shape, isEditing, exitEdit, getEmbedData, dark = false, inInbox = false }: LinkContentProps) => {
    const p = shape.props
    const c = dark ? DARK : LIGHT

    // ✅ 所有 Hook 必須在最上面
    const [isHovered, setIsHovered] = useState(false)
    // 縮圖載不到就退回地球圖示；記住是哪一張，換了網址會重新試
    const [brokenCover, setBrokenCover] = useState<string | null>(null)
    const coverSrc = p.image || p.thumbnail || null
    const cover = coverSrc === brokenCover ? null : coverSrc

    const displayHost = useMemo(() => {
        if (!p.url) return 'LINK'
        try {
            const url = new URL(p.url.startsWith('http') ? p.url : `https://${p.url}`)
            return url.hostname.replace('www.', '').toUpperCase()
        } catch {
            return p.url.replace(/^https?:\/\//, '').split('/')[0].toUpperCase()
        }
    }, [p.url])

    // 開始編輯時的網址：判斷有沒有換、以及 Esc 還原用。離開編輯就清掉
    const originalUrl = useRef<string | null>(null)
    useEffect(() => {
        if (isEditing) originalUrl.current ??= p.url ?? ''
        else originalUrl.current = null
    }, [isEditing, p.url])

    const patch = (props: Partial<TLCardProps>) => editor.updateShape<TLCardShape>({ id: shape.id, type: 'card', props })

    const commitUrl = async (input: string, fromBlur = false) => {
        const before = originalUrl.current
        if (before === null) return // 已經存過：Enter 之後輸入框消失時還會再來一次 blur
        originalUrl.current = null
        if (!input.trim() && fromBlur) {
            editor.deleteShapes([shape.id])
            return
        }
        const url = normalizeUrl(input)
        const embedData = getEmbedData(url)
        const changed = url !== normalizeUrl(before)
        patch({
            url,
            linkEmbedUrl: embedData.embedUrl,
            state: 'idle',
            // 影片和一般連結的預設大小不同，種類有變才改；否則保留使用者拉過的大小
            ...(embedData.isEmbeddable !== getEmbedData(before).isEmbeddable && (embedData.isEmbeddable ? { w: 400, h: 300 } : { w: 280, h: 200 })),
            // 換了網址，上一個網站的資料全部清掉
            ...(changed && { title: '', description: '', thumbnail: '', image: null }),
        })
        exitEdit()
        if (!url) return

        const meta = await fetchLinkMeta(url, embedData)
        const now = editor.getShape<TLCardShape>(shape.id)
        if (!now || now.props.url !== url) return // 等待時卡被刪了，或又換了網址
        if (!changed && (meta.failed || !meta.title)) return // 同一個網址這次讀不到：留著原本的資料
        patch({ title: meta.title ?? '', description: meta.description ?? '', thumbnail: meta.thumbnail ?? '' })
    }

    const cancelEdit = () => {
        const before = originalUrl.current ?? p.url ?? ''
        originalUrl.current = null
        // 影片卡進入編輯時會先拿掉 linkEmbedUrl，取消要還回來
        patch({ url: before, linkEmbedUrl: getEmbedData(before).embedUrl, state: 'idle' })
        exitEdit()
    }

    const openLink = useCallback(() => {
        const rawUrl = p.url
        if (!rawUrl) return
        const formattedUrl = normalizeUrl(rawUrl)
        openLinkExternal(formattedUrl)
    }, [p.url])

    // --- 編輯模式：有 embed → 播放模式；無 embed → 編輯 URL ---
    if (isEditing && p.linkEmbedUrl) {
        // 影片播放模式：移除遮罩，讓 iframe 可以互動
        return (
            <div style={{ width: '100%', height: '100%', position: 'relative' }}
                onPointerDown={(e) => e.stopPropagation()}
            >
                <iframe
                    src={p.linkEmbedUrl}
                    style={{ width: '100%', height: '100%', border: 'none', pointerEvents: 'auto' }}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                />
                {/* 點擊空白處退出播放模式提示 */}
                <div style={{
                    position: 'absolute', bottom: 8, right: 8,
                    background: 'rgba(0,0,0,0.5)', color: 'white',
                    fontSize: 11, padding: '3px 8px', borderRadius: 4,
                    pointerEvents: 'auto', cursor: 'pointer', zIndex: 10,
                }}
                    onClick={(e) => { e.stopPropagation(); exitEdit() }}
                >
                    ✕ 退出播放
                </div>
            </div>
        )
    }

    if (isEditing) {
        return (
            <div
                style={{
                    width: '100%', height: '100%', display: 'flex', alignItems: 'center',
                    padding: '24px', boxSizing: 'border-box', backgroundColor: c.card
                }}
                onPointerDown={(e) => e.stopPropagation()}
            >
                <input
                    autoFocus
                    value={p.url ?? ''}
                    onChange={(e) => patch({ url: e.target.value })}
                    onBlur={(e) => void commitUrl(e.target.value, true)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') void commitUrl(e.currentTarget.value)
                        if (e.key === 'Escape') cancelEdit()
                    }}
                    onPaste={(e) => {
                        const text = e.clipboardData.getData('text/plain').trim()
                        if (text.startsWith('http')) {
                            e.preventDefault()
                            void commitUrl(text)
                        }
                    }}
                    placeholder="貼上網址或影片連結..."
                    style={{
                        width: '100%', padding: '16px', border: `2px solid ${c.inputBorder}`, borderRadius: '12px', background: c.inputBg, color: c.inputText,
                        outline: 'none', fontSize: '16px', fontWeight: 500, boxShadow: '0 4px 12px rgba(0,0,0,0.05)'
                    }}
                />
            </div>
        )
    }

    return (
        <div
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            style={{
                height: '100%', width: '100%', display: 'flex', flexDirection: 'column',
                backgroundColor: c.card, overflow: 'hidden',
                pointerEvents: 'none',
                userSelect: 'none',
                position: 'relative',
            }}
        >
            {/* 右上角永遠顯示的開啟連結按鈕 */}
            {p.url && (
                <div
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => { e.stopPropagation(); openLink() }}
                    title="開啟連結"
                    style={{
                        position: 'absolute', top: 8, right: 8,
                        width: 28, height: 28,
                        background: isHovered ? 'rgba(0,0,0,0.55)' : 'rgba(0,0,0,0.35)',
                        borderRadius: 6,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 14, cursor: 'pointer', zIndex: 100,
                        pointerEvents: 'auto',
                        transition: 'background 0.15s',
                        color: 'white',
                    }}
                >
                    ↗
                </div>
            )}

            {/* 上方視覺區域 */}
            <div style={{
                width: '100%',
                ...(inInbox
                    ? (p.linkEmbedUrl ? { aspectRatio: '16 / 9' } : cover ? {} : { height: 96 })
                    : { height: p.linkEmbedUrl ? '65%' : (cover ? '50%' : '40%') }),
                backgroundColor: c.visual,
                position: 'relative',
                borderBottom: `1px solid ${c.divider}`
            }}>
                {p.linkEmbedUrl ? (
                    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
                        <iframe
                            src={p.linkEmbedUrl}
                            style={{ width: '100%', height: '100%', border: 'none', pointerEvents: isEditing ? 'auto' : 'none' }}
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                            allowFullScreen
                        />
                        {/* 編輯模式（雙擊後）移除遮罩，讓影片可以操作 */}
                        {!isEditing && (
                            <div
                                style={{
                                    position: 'absolute', inset: 0,
                                    pointerEvents: 'auto',
                                    cursor: 'grab',
                                    zIndex: 1,
                                }}
                            />
                        )}
                        {/* 提示文字：非編輯模式時提示雙擊播放 */}
                        {!isEditing && !inInbox && (
                            <div style={{
                                position: 'absolute', bottom: 8, left: '50%',
                                transform: 'translateX(-50%)',
                                background: 'rgba(0,0,0,0.5)', color: 'white',
                                fontSize: 11, padding: '3px 8px', borderRadius: 4,
                                pointerEvents: 'none', whiteSpace: 'nowrap',
                                zIndex: 2,
                            }}>
                                雙擊播放 · 拖拽移動
                            </div>
                        )}
                    </div>
                ) : cover ? (
                    <img
                        src={cover}
                        referrerPolicy="no-referrer"
                        style={inInbox
                            ? { display: 'block', width: '100%', maxHeight: 350, objectFit: 'contain', pointerEvents: 'none' }
                            : { width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none' }}
                        onError={() => setBrokenCover(cover)}
                        alt="preview"
                    />
                ) : (
                    <div style={{
                        width: '100%', height: '100%', display: 'flex', alignItems: 'center',
                        justifyContent: 'center', background: c.placeholder
                    }}>
                        <span style={{ fontSize: '32px' }}>🌐</span>
                    </div>
                )}
            </div>

            {/* 下方資訊區域 */}
            <div style={{
                flex: 1, minHeight: 0, padding: inInbox ? '14px 16px' : '8px 16px',
                display: 'flex', flexDirection: 'column',
                justifyContent: 'center', gap: inInbox ? '6px' : '4px 32px',
                // 白板卡高度固定：放不下的那一行（說明）換到右邊看不見的一欄，不會切一半
                ...(!inInbox && { flexWrap: 'wrap', alignContent: 'flex-start', overflow: 'hidden' }),
            }}>
                <div style={{
                    fontSize: inInbox ? '12px' : '11px', color: c.host, fontWeight: 800,
                    letterSpacing: '1.2px', width: '100%', marginBottom: '2px', textTransform: 'uppercase'
                }}>
                    {displayHost}
                </div>
                <div style={{
                    fontWeight: '700', width: '100%', fontSize: '20px', color: c.title, lineHeight: '1.25',
                    display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden'
                }}>
                    {p.title || (inInbox ? '沒有標題的連結' : '雙擊編輯連結')}
                </div>
                <div style={{
                    width: '100%', fontSize: '15px', color: c.desc, lineHeight: '1.5',
                    display: '-webkit-box', WebkitLineClamp: 1, WebkitBoxOrient: 'vertical', overflow: 'hidden'
                }}>
                    {p.description || p.url || ''}
                </div>
            </div>
        </div>
    )
}