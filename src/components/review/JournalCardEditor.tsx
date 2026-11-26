// src/components/JournalCardEditor.tsx
//
// 日記／週回顧卡的內嵌編輯器：工具列 ＋ tiptap ＋ 900ms debounce 自動存檔。
// 日記與週回顧是同一種卡，只差 journalDate 的格式（'2026-09-20' vs 'week-2026-38'），
// 所以存檔走的是同一支 onSaveJournal。
//
// ⚠️ 版面：外層 minHeight:0 不可省。flex column 的子項預設 min-height:auto，
//    少了它 flex:1 不會縮到小於內容高度，捲動就會外溢到祖先——這正是 RC1 的成因。
//
// 編輯器本體（擴充組合＋工具列）與文字卡片共用，見 extensions/richText.ts 的說明。
// 今日日記（JournalDayView）也用這支，只在外面多一排日期導覽。
// `/` 選單與 `[[` 補全也與文字卡片共用（EditorMenus.tsx）。

import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { useEditor as useTiptap, EditorContent } from '@tiptap/react'
import { richTextExtensions, RICH_TEXT_ATTRIBUTES } from '../card-shape/extensions/richText'
import { RichTextToolbar } from '../card-shape/sub-components/RichTextToolbar'
import { useEditorMenus } from '../card-shape/sub-components/EditorMenus'
import { extractCardName } from '../../hooks/useBacklinks'
import { buildLinkTargets } from '../../utils/cardLinks'
import { getSnapshotStore } from '../../utils/snapshot'
import type { BoardRecord } from '../../db'
import { findJournalCard, isUntouchedTemplate } from '../../utils/journalCards'
import { SAVE_STATUS_RESET_MS } from '../../constants'
import { onAppEvent } from '../../utils/appEvents'
import { T } from '../../theme/tokens'

interface JournalCardEditorProps {
    boards: BoardRecord[]
    /** 要編輯哪張卡：journalDate 的值。日記 '2026-09-20'，週回顧 'week-2026-38' */
    dateKey: string
    /** 卡片還不存在時，編輯器帶入的預設內容 */
    template: string
    onSaveJournal: (boardId: string, dateStr: string, html: string, shapeId: string | null) => void
    /** 內文欄寬上限；不給就吃滿容器 */
    maxWidth?: number
    /**
     * 外部寫入這張卡之後把它 +1，編輯器才會把新內容讀回來。
     * setContent 只在 dateKey 變動時跑，不加這個的話「一鍵記為沒有產出」寫進 IndexedDB 了，
     * 畫面上還是舊的空模板。
     */
    syncToken?: number
}

export function JournalCardEditor({ boards, dateKey, template, onSaveJournal, maxWidth, syncToken = 0 }: JournalCardEditorProps) {
    const card = findJournalCard(boards, dateKey)
    const journalBoardId = boards.find(b => b.isJournal)?.id ?? null

    // RC4：'none' ＝「這一天／這一週還沒有卡片」。少了它，初值一律是 'saved'，
    // 於是還沒寫過的日子一打開就顯示綠色「已儲存」，而月曆右欄同時寫著「尚無日記」。
    // 'none' 時狀態列整個不顯示——什麼都還沒發生，就不該報告任何狀態。
    // 已有卡片也從 'none' 起算：翻到舊週就亮「已儲存」，看起來像剛寫了什麼（v1.8.0／1.8.2 驗收都被問）。
    // 打了字才依序顯示 未儲存 → 儲存中… → 已儲存。
    const [saveStatus, setSaveStatus] = useState<'none' | 'saved' | 'saving' | 'pending'>('none')
    const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
    // 掛載當下與切換 dateKey 時 setContent 會觸發 onUpdate，那不是使用者編輯，不能當成待存
    const skipUpdate = useRef(true)

    const cardRef = useRef(card)
    const keyRef = useRef(dateKey)
    const boardIdRef = useRef(journalBoardId)
    const templateRef = useRef(template)
    const onSaveRef = useRef(onSaveJournal)
    cardRef.current = card
    keyRef.current = dateKey
    boardIdRef.current = journalBoardId
    templateRef.current = template
    onSaveRef.current = onSaveJournal

    // 還沒存的編輯：連「是哪一天的」一起記下來。debounce 計時器到點、切換日期、關掉復盤中心
    // 三條路都走 flushPending——以前卸載時只清掉計時器，最後 900ms 內打的字就沒了；切換日期時
    // 計時器晚點才觸發，讀到的已經是新那天的內容，舊那天的字一樣沒存到。
    const pending = useRef<{ html: string; key: string; card: typeof card; boardId: string | null; template: string } | null>(null)
    const flushPending = useCallback(() => {
        if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null }
        const p = pending.current
        pending.current = null
        if (!p) return
        // RC9：打了字又在同一個視窗內刪掉，這裡拿到的就是原封不動的模板——
        // 存下去只會生出一張「只有標題、一個字沒填」的空殼卡（實測確認，見 bugs.md RC9）。
        // 卡片已經存在就照常存：使用者可能是刻意清空。
        if (!p.card && isUntouchedTemplate(p.html, p.template)) { setSaveStatus('none'); return }
        setSaveStatus('saving')
        onSaveRef.current(p.card?.boardId ?? p.boardId ?? '', p.key, p.html, p.card?.shapeId ?? null)
        // 只在還停在同一天／同一週時才亮「已儲存」：打完字馬上翻週，這次補存是舊那週的，
        // 計時器到點時畫面已經是新的那週——以前會在沒打任何字的新週亮「已儲存」（v1.8.4 報告 P3）
        setTimeout(() => { if (keyRef.current === p.key) setSaveStatus('saved') }, SAVE_STATUS_RESET_MS)
    }, [])

    // `[[` 補全的候選：白板名＋卡片名。白板裡用的是 BacklinksContext 的增量索引，
    // 但復盤中心不在那個 Provider 底下，所以這裡由 boards 直接算（只在 boards 變動時重算）。
    const linkTargets = useMemo(() => {
        const cardNames: string[] = []
        for (const b of boards) {
            if (!b.snapshot) continue
            for (const shape of Object.values(getSnapshotStore(b.snapshot))) {
                if (shape.typeName !== 'shape' || shape.type !== 'card') continue
                if (shape.props?.type !== 'text' && shape.props?.type !== 'journal') continue
                const name = extractCardName(shape.props?.text ?? '')
                if (name) cardNames.push(name)
            }
        }
        return buildLinkTargets(boards.filter(b => !b.isHome).map(b => b.name), cardNames)
    }, [boards])
    const menuKeyRef = useRef<(e: KeyboardEvent) => boolean>(() => false)

    const tiptap = useTiptap({
        extensions: richTextExtensions('開始寫…，或按 / 選擇格式'),
        content: card?.text ?? template,
        editorProps: {
            attributes: { ...RICH_TEXT_ATTRIBUTES, style: 'outline:none' },
            // 回傳 true ＝ 攔下，PM 不再跑預設行為（原因見 EditorMenus.tsx 開頭）
            handleKeyDown: (_view, event) => menuKeyRef.current(event),
        },
        onUpdate: ({ editor }) => {
            if (skipUpdate.current) return
            setSaveStatus('pending')
            // 每次編輯都存最新的 HTML（日記不大，getHTML 很便宜）：卸載時編輯器可能已經被銷毀，
            // 那時候才去讀就來不及了
            pending.current = {
                html: editor.getHTML(), key: keyRef.current, card: cardRef.current,
                boardId: boardIdRef.current, template: templateRef.current,
            }
            if (saveTimer.current) clearTimeout(saveTimer.current)
            saveTimer.current = setTimeout(flushPending, 900)
        },
    })

    // 換日期前先把舊那天沒存的存掉。cleanup 會在下面那個 effect 換內容之前跑。
    // syncToken（外部寫進卡片）刻意不 flush：那時存下去會蓋掉外部剛寫的內容，維持原本的行為
    useEffect(() => flushPending, [dateKey, flushPending])

    // MCP 寫了正開著的這一天：沒有未存的編輯就重讀（有的話保留使用者正在打的字）
    const [externalToken, setExternalToken] = useState(0)
    useEffect(() => onAppEvent('journal-written-externally', ({ dateKey: k }) => {
        if (k === keyRef.current && !pending.current) setExternalToken(t => t + 1)
    }), [])

    useEffect(() => {
        skipUpdate.current = true
        const c = cardRef.current
        tiptap?.commands.setContent(c?.text ?? template, false)
        setSaveStatus('none')
        const t = setTimeout(() => { skipUpdate.current = false }, 120)
        return () => clearTimeout(t)
        // template 刻意不進 deps：它只在卡片不存在時當初值，跟著 dateKey 一起換就夠了
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dateKey, tiptap, syncToken, externalToken])


    const menuPopups = useEditorMenus(tiptap, true, linkTargets, menuKeyRef)

    const statusColor = saveStatus === 'pending' ? '#f59e0b' : saveStatus === 'saving' ? '#aaa' : '#22c55e'
    const statusText  = saveStatus === 'pending' ? '未儲存' : saveStatus === 'saving' ? '儲存中…' : '已儲存'

    // 工具列與內文同寬置中：原本工具列貼齊最左、內文在正中間，寬螢幕上兩者對不起來
    const column: React.CSSProperties = { maxWidth, margin: maxWidth ? '0 auto' : undefined, width: '100%' }

    return (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <div style={{ borderBottom: `1px solid ${T.borderLight}`, background: T.bgApp, padding: '0 28px', flexShrink: 0 }}>
                <RichTextToolbar
                    tiptap={tiptap}
                    style={{ ...column, borderBottom: 'none', borderRadius: 0, padding: '4px 0', background: 'transparent' }}
                    trailing={saveStatus !== 'none' && <span style={{ fontSize: 11, color: statusColor }}>{statusText}</span>}
                />
            </div>

            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '24px 28px' }}>
                <style>{`
                    .jce .ProseMirror { outline: none; color: ${T.textPrimary}; }
                    .jce .ProseMirror h2 { font-size: 18px; font-weight: 700; margin: 14px 0 6px; color: ${T.textPrimary}; }
                    .jce .ProseMirror p { margin: 4px 0; line-height: 1.8; }
                    .jce .ProseMirror ul, .jce .ProseMirror ol { padding-left: 20px; margin: 4px 0; }
                    .jce .ProseMirror li { margin: 2px 0; line-height: 1.7; }
                    .jce .ProseMirror strong { font-weight: 700; }
                `}</style>
                <div className="jce" style={{ ...column, fontSize: 15, color: T.textPrimary }}>
                    <EditorContent editor={tiptap} />
                </div>
            </div>
            {menuPopups}
        </div>
    )
}
