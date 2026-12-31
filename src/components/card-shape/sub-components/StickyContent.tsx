import { useRef, useEffect, useLayoutEffect, useState } from 'react'
import { useIsDarkMode } from '@tldraw/editor'
import { useEditor } from 'tldraw'
import type { TLCardShape, StickyColor } from '../type/CardShape'
import { STICKY_COLORS, STICKY_COLOR_LIST } from '../type/CardShape'
import { T } from '../../../theme/tokens'

interface StickyContentProps {
    shape: TLCardShape
    isEditing: boolean
    exitEdit: () => void
}

/** 字級由大到小：放得下就用大的，寫滿了才縮；最小 14（2026-12-31 以前固定用的大小） */
const FONT_SIZES = [20, 18, 16, 14]
const MIN_FONT = 14
/** 上下留白各 20 */
const PADDING_Y = 40

function toStickyColor(color: string): StickyColor {
    return STICKY_COLOR_LIST.includes(color as StickyColor) ? (color as StickyColor) : 'yellow'
}

export function StickyContent({ shape, isEditing, exitEdit }: StickyContentProps) {
    const editor = useEditor()
    const isDark = useIsDarkMode()
    const p = shape.props
    const textareaRef = useRef<HTMLTextAreaElement>(null)
    const rootRef = useRef<HTMLDivElement>(null)
    const textRef = useRef<HTMLDivElement>(null)
    const [fontSize, setFontSize] = useState(MIN_FONT)
    const lineH = fontSize * 1.5

    // 直接在畫面上逐級試，選放得下的最大字級
    useLayoutEffect(() => {
        const root = rootRef.current
        if (!root) return
        const fit = () => {
            const el = isEditing ? textareaRef.current : textRef.current
            if (!el || root.clientHeight === 0) return // 卡片在畫面外時 tldraw 會藏起來，量不到
            const room = p.h - PADDING_Y
            const { fontSize: oldSize, lineHeight: oldLine } = el.style
            const best = FONT_SIZES.find(size => {
                el.style.fontSize = `${size}px`
                el.style.lineHeight = `${size * 1.5}px`
                return el.scrollHeight <= room
            }) ?? MIN_FONT
            el.style.fontSize = oldSize
            el.style.lineHeight = oldLine
            setFontSize(best)
        }
        fit()
        // 捲回畫面內（從藏起來變成看得見）時重量一次
        const observer = new ResizeObserver(fit)
        observer.observe(root)
        return () => observer.disconnect()
    }, [p.text, p.w, p.h, isEditing])

    const stickyColor = toStickyColor(p.color)
    const colorStyle = STICKY_COLORS[stickyColor]
    const bgColor = isDark ? colorStyle.darkBg : colorStyle.bg
    const textColor = T.textPrimary

    useEffect(() => {
        if (isEditing && textareaRef.current) {
            textareaRef.current.focus()
        }
    }, [isEditing])

    const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        editor.updateShape({ id: shape.id, type: 'card', props: { text: e.target.value } })
    }

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === 'Escape') {
            e.preventDefault()
            exitEdit()
        }
    }

    return (
        <div ref={rootRef} style={{
            width: '100%',
            height: '100%',
            position: 'relative',
            overflow: 'hidden',
            backgroundColor: bgColor,
            borderRadius: 8,
        }}>
            {/* Fold corner triangle */}
            <div style={{
                position: 'absolute',
                bottom: 0,
                right: 0,
                width: 0,
                height: 0,
                borderStyle: 'solid',
                borderWidth: '0 0 24px 24px',
                borderColor: 'transparent transparent rgba(0,0,0,0.15) transparent',
                zIndex: 2,
                pointerEvents: 'none',
            }} />

            {/* 上下左右置中；編輯和顯示共用同一個外框，雙擊進編輯時字才不會跳位 */}
            <div
                // 編輯中點到文字以外的留白：不要讓輸入框失去焦點而跳出編輯
                onMouseDown={(e) => { if (isEditing && e.target !== textareaRef.current) e.preventDefault() }}
                style={{
                    padding: `${PADDING_Y / 2}px 12px`,
                    height: '100%',
                    boxSizing: 'border-box',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'center',
                    userSelect: isEditing ? undefined : 'none',
                }}
            >
                {isEditing ? (
                    <textarea
                        ref={textareaRef}
                        value={p.text || ''}
                        onChange={handleChange}
                        onKeyDown={handleKeyDown}
                        onBlur={exitEdit}
                        rows={1}
                        style={{
                            // 高度跟著字長高，才能垂直置中；超過卡片就捲動
                            fieldSizing: 'content',
                            width: '100%',
                            maxHeight: '100%',
                            resize: 'none',
                            border: 'none',
                            outline: 'none',
                            background: 'transparent',
                            padding: 0,
                            fontSize,
                            fontFamily: 'inherit',
                            color: textColor,
                            boxSizing: 'border-box',
                            lineHeight: `${lineH}px`,
                            textAlign: 'center',
                            overflowY: 'auto',
                        } as React.CSSProperties}
                    />
                ) : (
                    // 高度取整行，最後一行才不會被切一半
                    <div ref={textRef} className="sticky-text" style={{
                        fontSize,
                        color: textColor,
                        lineHeight: `${lineH}px`,
                        textAlign: 'center',
                        whiteSpace: 'pre-wrap',
                        wordBreak: 'break-word',
                        overflow: 'hidden',
                        flexShrink: 0,
                        // 不要改用 CSS 的 round(down, …)：Electron 37 拖曳時整個畫面程序會當掉（2026-12-31 實測）
                        maxHeight: Math.max(1, Math.floor((p.h - PADDING_Y) / lineH)) * lineH,
                    }}>
                        {p.text || ''}
                    </div>
                )}
            </div>
        </div>
    )
}
