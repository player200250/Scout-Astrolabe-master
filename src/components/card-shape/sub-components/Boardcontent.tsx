// BoardContent.tsx
import type { TLCardShape } from '../type/CardShape'
import { T } from '../../../theme/tokens'

interface BoardContentProps {
    shape: TLCardShape
    boardName?: string
    boardThumbnail?: string | null
    /** 連到的白板已經不存在 */
    missing?: boolean
}

export function BoardContent({ boardName, boardThumbnail, missing = false }: BoardContentProps) {
    return (
        <div
            style={{
                width: '100%', height: '100%',
                display: 'flex', flexDirection: 'column',
                overflow: 'hidden', position: 'relative',
                pointerEvents: 'none',
            }}
        >
            {/* 縮圖區 */}
            <div style={{
                flex: 1, overflow: 'hidden', position: 'relative',
                background: boardThumbnail ? 'transparent' : T.bgApp,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
                {boardThumbnail ? (
                    <img
                        src={boardThumbnail}
                        draggable={false}
                        style={{ width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none' }}
                    />
                ) : (
                    <div style={{ textAlign: 'center', color: T.textSecondary }}>
                        <div style={{ fontSize: 32, marginBottom: 8 }}>📋</div>
                        <div style={{ fontSize: 14 }}>{missing ? '白板已不存在' : '空白板'}</div>
                    </div>
                )}

                {/* 滑過時的提示。卡片內容不接滑鼠事件，所以用 CSS 看外框的 :hover（見 index.css） */}
                {!missing && (
                    <div className="board-enter-hint" style={{
                        position: 'absolute', inset: 0,
                        background: 'rgba(0,0,0,0.35)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        pointerEvents: 'none',
                    }}>
                        <div style={{
                            color: 'white', fontSize: 15, fontWeight: 600,
                            background: 'rgba(0,0,0,0.5)', padding: '6px 14px',
                            borderRadius: 8,
                        }}>
                            雙擊進入
                        </div>
                    </div>
                )}
            </div>

            {/* 底部白板名稱 */}
            <div style={{
                padding: '8px 12px', fontSize: 16, fontWeight: 600,
                color: T.textPrimary, borderTop: `1px solid ${T.borderLight}`,
                background: T.bgPanel, flexShrink: 0,
                display: 'flex', alignItems: 'center', gap: 6,
            }}>
                <span>📋</span>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {boardName || '未命名白板'}
                </span>
            </div>
        </div>
    )
}