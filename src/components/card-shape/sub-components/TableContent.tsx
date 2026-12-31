import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import type { ReactNode } from 'react'
import { useEditor, useValue } from 'tldraw'
import {
    DndContext, closestCenter, PointerSensor, useSensor, useSensors,
    type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { TLCardShape, TableRow } from '../type/CardShape'
import { T } from '../../../theme/tokens'
import { useCardClick } from '../useCardClick'

interface TableContentProps {
    shape: TLCardShape
    /** 收件匣詳情：沒有選取卡片的概念，直接可以編輯 */
    inInbox?: boolean
}

const ROW_HEIGHT = 36
/** 刪到剩一列時的高度：標題列 40 ＋「新增列」32 ＋邊框 */
const MIN_HEIGHT = 74

function genId() {
    return `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
}

type SortableReturn = ReturnType<typeof useSortable>
interface RowHandle {
    setActivatorNodeRef: SortableReturn['setActivatorNodeRef']
    listeners: SortableReturn['listeners']
    attributes: SortableReturn['attributes']
}

/**
 * 可排序的表格列。用 render-prop 讓 cell JSX 留在原本的 closure 裡（不必把十多個
 * handler/state 當 props 傳）。transform 套在 <tr>，拖曳把手套 activator listeners。
 */
function SortableRow({ id, onMouseEnter, onMouseLeave, children }: {
    id: string
    onMouseEnter?: () => void
    onMouseLeave?: () => void
    children: (handle: RowHandle) => ReactNode
}) {
    const { setNodeRef, setActivatorNodeRef, listeners, attributes, transform, transition, isDragging } = useSortable({ id })
    return (
        <tr
            ref={setNodeRef}
            onMouseEnter={onMouseEnter}
            onMouseLeave={onMouseLeave}
            style={{
                transform: CSS.Transform.toString(transform),
                transition,
                opacity: isDragging ? 0.5 : 1,
            }}
        >
            {children({ setActivatorNodeRef, listeners, attributes })}
        </tr>
    )
}

export function TableContent({ shape, inInbox = false }: TableContentProps) {
    const editor = useEditor()
    const cardClick = useCardClick(editor, shape.id, inInbox)
    // × 和拖曳把手只在卡片選取後出現：沒選取時誤點會直接刪掉一列
    const isActive = useValue('table active', () => inInbox || editor.getSelectedShapeIds().includes(shape.id), [editor, shape.id, inInbox])
    const scrollRef = useRef<HTMLDivElement>(null)
    const tableRef = useRef<HTMLTableElement>(null)
    /** 表格下方還空著多少（負數＝超出、要捲動）；拉高過的卡片才會是正的 */
    const slack = useCallback(() => (scrollRef.current?.clientHeight ?? 0) - (tableRef.current?.offsetHeight ?? 0), [])
    const p = shape.props
    const cols = p.tableCols ?? 3
    // 未設視為開啟（向後相容：既有表格維持首列標題樣式）
    const headerRow = p.tableHeaderRow ?? true
    const tableData = useMemo(() => p.tableData ?? [] as TableRow[], [p.tableData])

    const [editingCell, setEditingCell] = useState<{ rowIdx: number; colIdx: number } | null>(null)
    const [isHoveringFooter, setIsHoveringFooter] = useState(false)
    const [hoveredRow, setHoveredRow] = useState<number | null>(null)
    const inputRef = useRef<HTMLInputElement>(null)
    // Prevents onBlur from clearing editingCell when navigating cell-to-cell
    const navigatingRef = useRef(false)
    const byKeyRef = useRef(false)

    useEffect(() => {
        if (editingCell && inputRef.current) {
            inputRef.current.focus()
            // 用點的：游標放最後，免得一打字就把整格蓋掉；用 Tab／Enter 跳過來的：全選，方便重打
            if (byKeyRef.current) inputRef.current.select()
            else inputRef.current.setSelectionRange(inputRef.current.value.length, inputRef.current.value.length)
            byKeyRef.current = false
        }
    }, [editingCell])

    const enterCell = useCallback((rowIdx: number, colIdx: number) => {
        navigatingRef.current = true
        if (!inInbox) editor.setEditingShape(shape.id)
        setEditingCell({ rowIdx, colIdx })
        requestAnimationFrame(() => { navigatingRef.current = false })
    }, [editor, shape.id, inInbox])

    const exitEditing = useCallback(() => {
        setEditingCell(null)
        if (!inInbox) editor.setEditingShape(null)
    }, [editor, inInbox])

    const handleCellBlur = useCallback(() => {
        if (navigatingRef.current) return
        exitEditing()
    }, [exitEditing])

    const updateCell = useCallback((rowIdx: number, colIdx: number, value: string) => {
        const newData = tableData.map((row, ri) => {
            if (ri !== rowIdx) return row
            return { ...row, cells: row.cells.map((cell, ci) => ci === colIdx ? { ...cell, content: value } : cell) }
        })
        editor.updateShape({ id: shape.id, type: 'card', props: { tableData: newData } })
    }, [editor, shape.id, tableData])

    const handleKeyDown = useCallback((e: React.KeyboardEvent, rowIdx: number, colIdx: number) => {
        if (e.key === 'Tab') {
            e.preventDefault()
            let newRow = rowIdx
            let newCol = colIdx
            if (e.shiftKey) {
                newCol--
                if (newCol < 0) { newCol = cols - 1; newRow-- }
                if (newRow < 0) { newRow = tableData.length - 1 }
            } else {
                newCol++
                if (newCol >= cols) { newCol = 0; newRow++ }
                if (newRow >= tableData.length) { newRow = 0 }
            }
            navigatingRef.current = true
            requestAnimationFrame(() => { navigatingRef.current = false })
            byKeyRef.current = true
            setEditingCell({ rowIdx: newRow, colIdx: newCol })
        } else if (e.key === 'Enter') {
            e.preventDefault()
            let newRow = rowIdx + 1
            if (newRow >= tableData.length) newRow = 0
            navigatingRef.current = true
            requestAnimationFrame(() => { navigatingRef.current = false })
            byKeyRef.current = true
            setEditingCell({ rowIdx: newRow, colIdx })
        } else if (e.key === 'Escape') {
            e.preventDefault()
            exitEditing()
        }
    }, [cols, tableData.length, exitEditing])

    const deleteRow = useCallback((rowIdx: number) => {
        if (tableData.length <= 1) return
        const newData = tableData.filter((_, ri) => ri !== rowIdx)
        // 剛好貼合才跟著縮；使用者拉高過的卡片維持原高
        const rowH = tableRef.current?.rows[rowIdx]?.offsetHeight ?? ROW_HEIGHT
        const newH = slack() > 2 ? p.h : Math.max(MIN_HEIGHT, p.h - rowH)
        editor.updateShape({ id: shape.id, type: 'card', props: { tableData: newData, h: newH } })
    }, [editor, shape.id, tableData, p.h, slack])

    const addRow = useCallback(() => {
        const newRow: TableRow = {
            id: `row_${genId()}`,
            cells: Array.from({ length: cols }, () => ({ id: `cell_${genId()}`, content: '' }))
        }
        const newData = [...tableData, newRow]
        // 只長不縮：空位夠放就不動，不夠才長高
        const newH = p.h + Math.max(0, ROW_HEIGHT + 1 - slack())
        editor.updateShape({ id: shape.id, type: 'card', props: { tableData: newData, h: newH } })
    }, [editor, shape.id, tableData, cols, p.h, slack])

    // distance 約束：純點擊（進格編輯）不會誤觸發拖曳
    const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))

    const handleRowDragEnd = useCallback((e: DragEndEvent) => {
        const { active, over } = e
        if (!over || active.id === over.id) return
        const oldIndex = tableData.findIndex(r => r.id === active.id)
        const newIndex = tableData.findIndex(r => r.id === over.id)
        if (oldIndex < 0 || newIndex < 0) return
        const newData = [...tableData]
        const [moved] = newData.splice(oldIndex, 1)
        newData.splice(newIndex, 0, moved)
        editor.updateShape({ id: shape.id, type: 'card', props: { tableData: newData } })
    }, [editor, shape.id, tableData])

    const borderColor = T.borderLight
    const headerBg = T.bgHover
    const oddRowBg = T.bgApp
    const textColor = T.textPrimary
    const mutedColor = T.textSecondary

    return (
        <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div ref={scrollRef} style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden' }}>
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleRowDragEnd}>
                    <table ref={tableRef} style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
                        <tbody>
                            <SortableContext items={tableData.map(r => r.id)} strategy={verticalListSortingStrategy}>
                                {tableData.map((row, rowIdx) => {
                                    const isHeader = headerRow && rowIdx === 0
                                    const isOdd = rowIdx % 2 === 1
                                    const rowBg = isHeader ? headerBg : isOdd ? oddRowBg : (T.bgPanel)
                                    const showRowControls = isActive && hoveredRow === rowIdx && tableData.length > 1

                                    return (
                                        <SortableRow
                                            key={row.id}
                                            id={row.id}
                                            onMouseEnter={() => setHoveredRow(rowIdx)}
                                            onMouseLeave={() => setHoveredRow(null)}
                                        >
                                            {(handle) => row.cells.map((cell, colIdx) => {
                                                const isEditing = editingCell?.rowIdx === rowIdx && editingCell?.colIdx === colIdx
                                                return (
                                                    <td
                                                        key={cell.id}
                                                        title={cell.content || undefined}
                                                        onPointerDown={(e) => cardClick(e, () => enterCell(rowIdx, colIdx))}
                                                        style={{
                                                            background: rowBg,
                                                            border: `1px solid ${borderColor}`,
                                                            padding: 0,
                                                            position: 'relative',
                                                            height: isHeader ? 40 : 36,
                                                            cursor: 'text',
                                                        }}
                                                    >
                                                        {isEditing ? (
                                                            <input
                                                                ref={inputRef}
                                                                value={cell.content}
                                                                onChange={(e) => updateCell(rowIdx, colIdx, e.target.value)}
                                                                onKeyDown={(e) => handleKeyDown(e, rowIdx, colIdx)}
                                                                onBlur={handleCellBlur}
                                                                onPointerDown={(e) => e.stopPropagation()}
                                                                style={{
                                                                    position: 'absolute', inset: 0,
                                                                    width: '100%', height: '100%',
                                                                    border: 'none',
                                                                    outline: `2px solid #3b82f6`,
                                                                    outlineOffset: -2,
                                                                    background: T.accentBg,
                                                                    padding: '0 12px',
                                                                    fontSize: 16,
                                                                    fontWeight: isHeader ? 500 : 400,
                                                                    color: textColor,
                                                                    boxSizing: 'border-box',
                                                                    fontFamily: 'inherit',
                                                                }}
                                                            />
                                                        ) : (
                                                            <div style={{
                                                                padding: colIdx === 0 ? '0 12px 0 18px' : '0 12px',
                                                                fontSize: 16,
                                                                fontWeight: isHeader ? 500 : 400,
                                                                color: textColor,
                                                                // 不用 flex：flex 容器裡的文字不會出現「…」
                                                                lineHeight: '35px',
                                                                overflow: 'hidden',
                                                                textOverflow: 'ellipsis',
                                                                whiteSpace: 'nowrap',
                                                                userSelect: 'none',
                                                            }}>
                                                                {cell.content}
                                                            </div>
                                                        )}
                                                        {colIdx === 0 && showRowControls && (
                                                            <button
                                                                ref={handle.setActivatorNodeRef}
                                                                {...handle.attributes}
                                                                {...handle.listeners}
                                                                onPointerDown={(e) => { e.stopPropagation(); handle.listeners?.onPointerDown?.(e) }}
                                                                title="拖曳排序"
                                                                style={{
                                                                    position: 'absolute', left: 1,
                                                                    top: '50%', transform: 'translateY(-50%)',
                                                                    background: 'none', border: 'none',
                                                                    cursor: 'grab', color: mutedColor,
                                                                    padding: '0 1px', fontSize: 13, lineHeight: 1,
                                                                    display: 'flex', alignItems: 'center',
                                                                    touchAction: 'none',
                                                                }}
                                                            >
                                                                ⠿
                                                            </button>
                                                        )}
                                                        {colIdx === cols - 1 && showRowControls && (
                                                            <button
                                                                onPointerDown={(e) => { if (e.button !== 0) return; e.stopPropagation(); deleteRow(rowIdx) }}
                                                                title="刪除這一列"
                                                                style={{
                                                                    position: 'absolute', right: 4,
                                                                    top: '50%', transform: 'translateY(-50%)',
                                                                    background: 'none', border: 'none',
                                                                    cursor: 'pointer', color: '#ef4444',
                                                                    padding: '0 2px', fontSize: 16, lineHeight: 1,
                                                                    display: 'flex', alignItems: 'center',
                                                                }}
                                                            >
                                                                ×
                                                            </button>
                                                        )}
                                                    </td>
                                                )
                                            })}
                                        </SortableRow>
                                    )
                                })}
                            </SortableContext>
                        </tbody>
                    </table>
                </DndContext>
            </div>

            {/* Add row footer */}
            <div
                onMouseEnter={() => setIsHoveringFooter(true)}
                onMouseLeave={() => setIsHoveringFooter(false)}
                onPointerDown={(e) => cardClick(e, addRow)}
                style={{
                    height: 32, flexShrink: 0,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    cursor: 'pointer',
                    borderTop: `1px solid ${borderColor}`,
                    color: isHoveringFooter ? '#3b82f6' : mutedColor,
                    fontSize: 14, fontWeight: 500,
                    background: isHoveringFooter ? (T.accentBg) : 'transparent',
                    transition: 'color 0.15s, background 0.15s',
                    userSelect: 'none',
                }}
            >
                + 新增列
            </div>
        </div>
    )
}
