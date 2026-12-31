import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { useEditor, useValue } from 'tldraw'
import type { TLCardShape, ColorSwatch } from '../type/CardShape'
import { getContrastColor, normalizeHex } from '../../../utils/colorSwatchUtils'
import { T } from '../../../theme/tokens'
import { useCardClick } from '../useCardClick'

function genId() {
    return `sw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
}

function computeH(count: number) {
    return 100 + Math.max(0, count - 1) * 36 + 40
}

type PickerState = { mode: 'add' } | { mode: 'edit'; swatchId: string }

interface ColorSwatchContentProps {
    shape: TLCardShape
    /** 收件匣詳情：沒有選取卡片的概念，直接可以編輯 */
    inInbox?: boolean
}

export function ColorSwatchContent({ shape, inInbox = false }: ColorSwatchContentProps) {
    const editor = useEditor()
    const cardClick = useCardClick(editor, shape.id, inInbox)
    // × 只在卡片選取後出現：沒選取時誤點會直接刪掉顏色
    const isActive = useValue('swatch active', () => inInbox || editor.getSelectedShapeIds().includes(shape.id), [editor, shape.id, inInbox])
    const swatches = useMemo(() => (shape.props.swatches ?? []) as ColorSwatch[], [shape.props.swatches])
    const mainSwatch = swatches[0]
    const extraSwatches = swatches.slice(1)

    const [pickerState, setPickerState] = useState<PickerState | null>(null)
    const [pickerHex, setPickerHex] = useState('#3B82F6')
    const [pickerName, setPickerName] = useState('')
    const [footerHovered, setFooterHovered] = useState(false)
    const [hoveredSwatchId, setHoveredSwatchId] = useState<string | null>(null)
    const validHex = normalizeHex(pickerHex)
    const hexInputRef = useRef<HTMLInputElement>(null)

    useEffect(() => {
        if (pickerState) hexInputRef.current?.select()
    }, [pickerState])

    // Close picker when shape is deselected
    useEffect(() => {
        if (!pickerState || inInbox) return
        const cleanup = editor.store.listen(() => {
            if (!editor.getSelectedShapeIds().includes(shape.id)) {
                setPickerState(null)
            }
        }, { scope: 'session' })
        return cleanup
    }, [editor, shape.id, pickerState, inInbox])

    const openAdd = useCallback(() => {
        setPickerHex('#3B82F6')
        setPickerName('')
        setPickerState({ mode: 'add' })
    }, [])

    const openEdit = useCallback((swatch: ColorSwatch) => {
        setPickerHex(swatch.hex)
        setPickerName(swatch.name)
        setPickerState({ mode: 'edit', swatchId: swatch.id })
    }, [])

    const closePicker = useCallback(() => setPickerState(null), [])

    const confirmPicker = useCallback(() => {
        const hex = normalizeHex(pickerHex)
        if (!hex) return

        if (pickerState?.mode === 'add') {
            if (swatches.length >= 8) return
            const newSwatches = [...swatches, { id: genId(), hex, name: pickerName.trim() }]
            editor.updateShape({
                id: shape.id, type: 'card',
                // 只長不縮：使用者拉高過的卡片維持原高
                props: { swatches: newSwatches, h: Math.max(shape.props.h, computeH(newSwatches.length)) },
            })
        } else if (pickerState?.mode === 'edit') {
            const newSwatches = swatches.map(s =>
                s.id === pickerState.swatchId ? { ...s, hex, name: pickerName.trim() } : s
            )
            editor.updateShape({ id: shape.id, type: 'card', props: { swatches: newSwatches } })
        }
        closePicker()
    }, [pickerState, pickerHex, pickerName, swatches, shape.id, shape.props.h, editor, closePicker])

    const deleteSwatch = useCallback((swatchId: string) => {
        if (swatches.length <= 1) return
        const newSwatches = swatches.filter(s => s.id !== swatchId)
        editor.updateShape({
            id: shape.id, type: 'card',
            props: { swatches: newSwatches, h: shape.props.h > computeH(swatches.length) ? shape.props.h : computeH(newSwatches.length) },
        })
    }, [swatches, shape.id, shape.props.h, editor])

    if (!mainSwatch) return null

    const mainHex = mainSwatch.hex
    const mainTextColor = getContrastColor(mainHex)
    const border = T.borderLight
    const textColor = T.textPrimary
    const mutedColor = T.textSecondary
    const pickerBg = T.bgPanel
    const pickerBorder = T.borderLight
    const inputBg = T.bgApp

    return (
        <div
            style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden', position: 'relative' }}
        >
            {/* Main swatch block */}
            <div
                style={{
                    height: 100, flexShrink: 0,
                    backgroundColor: mainHex,
                    display: 'flex', flexDirection: 'column',
                    alignItems: 'center', justifyContent: 'center',
                    cursor: 'pointer', userSelect: 'none',
                }}
                onPointerDown={(e) => cardClick(e, () => openEdit(mainSwatch))}
            >
                <div style={{ fontSize: 18, fontWeight: 700, color: mainTextColor, letterSpacing: '0.06em', fontFamily: 'monospace' }}>
                    {mainHex}
                </div>
                {mainSwatch.name && (
                    <div style={{ fontSize: 15, color: mainTextColor, opacity: 0.85, marginTop: 4 }}>
                        {mainSwatch.name}
                    </div>
                )}
            </div>

            {/* Extra swatches */}
            <div style={{ flex: 1, overflowY: 'auto' }}>
                {extraSwatches.map(swatch => (
                    <div
                        key={swatch.id}
                        style={{
                            height: 36, display: 'flex', alignItems: 'center',
                            borderTop: `1px solid ${border}`,
                            cursor: 'pointer', userSelect: 'none',
                        }}
                        onMouseEnter={() => setHoveredSwatchId(swatch.id)}
                        onMouseLeave={() => setHoveredSwatchId(null)}
                        onPointerDown={(e) => cardClick(e, () => openEdit(swatch))}
                    >
                        <div style={{ width: 40, height: '100%', flexShrink: 0, backgroundColor: swatch.hex }} />
                        <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, padding: '0 10px', overflow: 'hidden' }}>
                            <span style={{ fontFamily: 'monospace', fontSize: 15, color: textColor, fontWeight: 600, flexShrink: 0 }}>
                                {swatch.hex}
                            </span>
                            {swatch.name && (
                                <span title={swatch.name} style={{ fontSize: 15, color: mutedColor, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {swatch.name}
                                </span>
                            )}
                        </div>
                        {isActive && hoveredSwatchId === swatch.id && swatches.length > 1 && (
                            <button
                                onPointerDown={(e) => { if (e.button !== 0) return; e.stopPropagation(); deleteSwatch(swatch.id) }}
                                title="刪除這個顏色"
                                style={{
                                    width: 24, height: 24, borderRadius: 4, border: 'none',
                                    background: 'none', cursor: 'pointer',
                                    color: '#ef4444', fontSize: 17, lineHeight: 1,
                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                    flexShrink: 0, marginRight: 6,
                                }}
                            >
                                ×
                            </button>
                        )}
                    </div>
                ))}
            </div>

            {/* Footer: add button */}
            {swatches.length < 8 && !pickerState && (
                <div
                    onMouseEnter={() => setFooterHovered(true)}
                    onMouseLeave={() => setFooterHovered(false)}
                    onPointerDown={(e) => cardClick(e, openAdd)}
                    style={{
                        height: 40, flexShrink: 0,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        borderTop: `1px solid ${border}`,
                        color: footerHovered ? '#3b82f6' : mutedColor,
                        fontSize: 14, fontWeight: 500, cursor: 'pointer',
                        background: footerHovered ? (T.accentBg) : 'transparent',
                        transition: 'color 0.15s, background 0.15s',
                        userSelect: 'none',
                    }}
                >
                    + 新增顏色
                </div>
            )}

            {/* Picker panel overlay */}
            {pickerState && (
                <div
                    style={{
                        // 白板：蓋在卡片下半部；收件匣的卡片跟著內容長高，要排在下面，不然上緣會被裁掉
                        position: inInbox ? 'relative' : 'absolute', left: 0, right: 0, bottom: 0, flexShrink: 0,
                        background: pickerBg,
                        borderTop: `1px solid ${pickerBorder}`,
                        padding: '10px 12px 12px',
                        boxSizing: 'border-box',
                        zIndex: 10,
                        boxShadow: T.shadowUp,
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onPointerUp={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                        <input
                            type="color"
                            value={validHex?.toLowerCase() ?? '#3b82f6'}
                            onChange={(e) => setPickerHex(e.target.value.toUpperCase())}
                            style={{
                                width: 36, height: 32, borderRadius: 6,
                                border: `1px solid ${pickerBorder}`,
                                cursor: 'pointer', padding: 2, flexShrink: 0,
                                boxSizing: 'border-box',
                            }}
                        />
                        <input
                            ref={hexInputRef}
                            value={pickerHex}
                            onChange={(e) => setPickerHex(e.target.value.toUpperCase())}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') confirmPicker()
                                if (e.key === 'Escape') closePicker()
                            }}
                            placeholder="#000000"
                            style={{
                                flex: 1, height: 32, borderRadius: 6,
                                border: `1px solid ${validHex ? pickerBorder : '#ef4444'}`,
                                background: inputBg, color: textColor,
                                padding: '0 8px', fontSize: 15, minWidth: 0,
                                outline: 'none', fontFamily: 'monospace',
                                boxSizing: 'border-box',
                            }}
                        />
                    </div>
                    <input
                        value={pickerName}
                        onChange={(e) => setPickerName(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') confirmPicker()
                            if (e.key === 'Escape') closePicker()
                        }}
                        placeholder="顏色名稱（選填）"
                        style={{
                            width: '100%', height: 30, borderRadius: 6, marginBottom: 10,
                            border: `1px solid ${pickerBorder}`,
                            background: inputBg, color: textColor,
                            padding: '0 8px', fontSize: 15,
                            outline: 'none', boxSizing: 'border-box',
                        }}
                    />
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', alignItems: 'center' }}>
                        {!validHex && <span style={{ flex: 1, fontSize: 13, color: '#ef4444' }}>要 3 或 6 碼，例 3B82F6</span>}
                        <button
                            onClick={closePicker}
                            style={{
                                padding: '5px 14px', borderRadius: 7, fontSize: 14, flexShrink: 0,
                                border: `1px solid ${pickerBorder}`,
                                background: 'transparent', color: textColor, cursor: 'pointer',
                            }}
                        >取消</button>
                        <button
                            onClick={confirmPicker}
                            disabled={!validHex}
                            style={{
                                padding: '5px 14px', borderRadius: 7, fontSize: 14, fontWeight: 600, flexShrink: 0,
                                border: 'none',
                                background: validHex ? '#3b82f6' : (T.bgMuted),
                                color: validHex ? '#fff' : (T.textMuted),
                                cursor: validHex ? 'pointer' : 'not-allowed',
                            }}
                        >確認</button>
                    </div>
                </div>
            )}
        </div>
    )
}
