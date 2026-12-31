// src/components/inbox/InboxDetailBody.tsx
//
// 收件匣詳情的內容區：每種卡片怎麼看、怎麼改（開發 5 第一期）。
// 直接用白板卡片的元件（同一份存檔、同一套編輯行為），差別只在外框：
// - 文字卡：一直可編輯（同雙擊文字卡跳出的視窗），只有剛新增的卡會自動把游標放進去，
//   不然一選到卡就搶走焦點，M／T／K／L／D 都按不了。
// - 待辦卡：一直是編輯狀態，可以直接打勾、改字、加項目。
// - 圖片：完整顯示不裁切（規格），不用白板那個固定大小的框。
// - 其他卡片元件是照白板卡片的小字設計的，用 zoom 放大到內文 18px、最小 14px（使用者眼睛不好）。
// - 每種卡同一個寬度、同一種底色；便利貼、標題、日誌要看得到全文，不裁字。

import type { Editor } from 'tldraw'
import { useIsDark } from '../../theme/ThemeContext'
import type { TLCardShape } from '../card-shape/type/CardShape'
import { TextContent } from '../card-shape/sub-components/TextContent'
import { TodoContent } from '../card-shape/sub-components/TodoContent'
import { LinkContent } from '../card-shape/sub-components/LinkContent'
import { TableContent } from '../card-shape/sub-components/TableContent'
import { ColorSwatchContent } from '../card-shape/sub-components/ColorSwatchContent'
import { FileContent } from '../card-shape/sub-components/FileContent'
import { CardContent } from '../card-shape/sub-components/CardContent'
import { getEmbedData } from '../card-shape/utils/embedUtils'
import * as imageStore from '../../platform/imageStore'
import { openFileCard } from '../../utils/openFileCard'
import { sanitizeCardHtml } from '../../utils/safeHtml'
import { T } from '../../theme/tokens'

/**
 * 白板卡片元件的內文 px 不一（12～15），乘上倍率讓收件匣裡的內文一律約 18px。
 * 乘完仍小於 14px 的小字（待辦日期、連結網域）另外調，見 index.css 的 .inbox-todo 與 LinkContent 的 inInbox。
 */
const ZOOM: Record<string, number> = {
    todo: 1.2,      // 項目 15
    link: 1.2,      // 描述 15
    table: 1.125,   // 儲存格 16
    board: 1.125,   // 白板名 16
    sticky: 1.286,  // 內文 14
    color: 1.2,     // 色碼 15
    file: 1.2,      // 檔名 15
}

const noop = () => {}

export function InboxDetailBody({ editor, shape, isNew }: { editor: Editor; shape: TLCardShape; isNew: boolean }) {
    const isDark = useIsDark()
    const p = shape.props
    const zoom = ZOOM[p.type] ?? 1

    if (p.type === 'text') {
        return (
            <div className="inbox-text" style={{ flex: 1, minHeight: 280, display: 'flex', flexDirection: 'column', border: `1px solid ${T.inboxBorder}`, borderRadius: 12, overflow: 'hidden', background: T.bgPanel }}>
                <TextContent key={shape.id} editor={editor} shape={shape} isEditing exitEdit={noop} preventResize autoFocus={isNew} />
            </div>
        )
    }

    if (p.type === 'image') {
        const src = imageStore.getImageSrc(p)
        return (
            <div>
                {src
                    ? <img src={src} alt="" style={{ display: 'block', maxWidth: '100%', height: 'auto', borderRadius: 12, border: `1px solid ${T.inboxBorder}` }} />
                    : <div style={{ fontSize: 16, color: T.inboxMuted }}>圖片讀不到</div>}
                <button type="button" onClick={() => void imageStore.openImageExternally(p)} style={linkBtn}>用看圖程式打開</button>
            </div>
        )
    }

    if (p.type === 'todo') {
        return (
            <div className="inbox-todo">
                <Zoomed zoom={zoom}>
                    <TodoContent key={shape.id} shape={shape} isEditing exitEdit={noop} />
                </Zoomed>
            </div>
        )
    }

    if (p.type === 'link') {
        const isEditing = p.state === 'editing'
        const isVideo = !!p.linkEmbedUrl
        // 白板上是雙擊進編輯（影片＝播放）；收件匣沒有畫布，改給一顆按鈕
        return (
            <div>
                <Zoomed zoom={zoom} aspectRatio={isEditing && isVideo ? '16 / 9' : undefined}>
                    <LinkContent key={shape.id} editor={editor} shape={shape} isEditing={isEditing}
                        exitEdit={() => editor.updateShape<TLCardShape>({ id: shape.id, type: 'card', props: { state: 'idle' } })}
                        getEmbedData={getEmbedData} dark={isDark} inInbox />
                </Zoomed>
                {!isEditing && (
                    <div style={{ display: 'flex', gap: 10 }}>
                        {isVideo && <button type="button" onClick={() => editor.updateShape<TLCardShape>({ id: shape.id, type: 'card', props: { state: 'editing' } })} style={linkBtn}>播放影片</button>}
                        {/* 有 linkEmbedUrl 的編輯狀態是播放，所以先拿掉；存檔或取消時 LinkContent 會補回來 */}
                        <button type="button" onClick={() => editor.updateShape<TLCardShape>({ id: shape.id, type: 'card', props: { state: 'editing', linkEmbedUrl: null } })} style={linkBtn}>編輯網址</button>
                    </div>
                )}
            </div>
        )
    }

    if (p.type === 'table') return <Zoomed zoom={zoom}><TableContent key={shape.id} shape={shape} inInbox /></Zoomed>
    if (p.type === 'color') return <Zoomed zoom={zoom}><ColorSwatchContent key={shape.id} shape={shape} inInbox /></Zoomed>

    if (p.type === 'file') {
        return (
            <div>
                <Zoomed zoom={zoom}><FileContent shape={shape} inInbox /></Zoomed>
                {p.storedName && <button type="button" onClick={() => void openFileCard(p.storedName!)} style={linkBtn}>打開檔案</button>}
            </div>
        )
    }

    // 日誌：白板的唯讀畫面是固定高度、超過就裁掉，收件匣要看得到全文，所以自己排
    if (p.type === 'journal') {
        return (
            <Zoomed zoom={1}>
                <div>
                    <div style={{ padding: '10px 16px', fontSize: 15, fontWeight: 600, color: T.inboxTag, borderBottom: `1px solid ${T.inboxBorder}` }}>{p.journalDate ?? '今日'}</div>
                    <div className="inbox-journal tiptap-readonly" style={{ padding: '14px 16px', fontSize: 18, lineHeight: 1.75, color: T.inboxBody, wordBreak: 'break-word' }}
                        dangerouslySetInnerHTML={{ __html: sanitizeCardHtml(p.text || '') }} />
                    {(p.tags ?? []).length > 0 && <div style={{ padding: '0 16px 12px', fontSize: 14, color: T.inboxTag }}>{(p.tags ?? []).map(t => `#${t}`).join('  ')}</div>}
                </div>
            </Zoomed>
        )
    }

    // 標題、便利貼：跟著內容長高，不裁字；白板卡：縮圖區要固定高度
    return (
        <div className={`inbox-${p.type}`}>
            <Zoomed zoom={zoom} height={p.type === 'board' ? 296 : undefined} minHeight={p.type === 'sticky' ? 140 : p.type === 'heading' ? 72 : undefined}>
                <CardContent editor={editor} shape={shape} isEditing={false} exitEdit={noop} />
            </Zoomed>
        </div>
    )
}

/**
 * 卡片元件外框：每種卡都拉滿詳情寬度（上限 1200 由外層管），不沿用白板上的卡片寬度。
 * width 100% 就是可用寬度——Chromium 的 zoom 不會放大百分比，不用再除以 zoom。
 * 用 grid：沒給高度時跟著內容長，minHeight 時內容（height:100%）也撐得滿。
 */
function Zoomed({ zoom, height, minHeight, aspectRatio, children }: { zoom: number; height?: number; minHeight?: number; aspectRatio?: string; children: React.ReactNode }) {
    return (
        <div style={{
            zoom,
            width: '100%',
            boxSizing: 'border-box',
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr)',
            height,
            minHeight,
            aspectRatio,
            border: `1px solid ${T.inboxBorder}`,
            borderRadius: 12 / zoom,
            overflow: 'hidden',
            background: T.bgPanel,
            position: 'relative',
        }}>
            {children}
        </div>
    )
}

const linkBtn: React.CSSProperties = {
    marginTop: 12, height: 38, padding: '0 14px', borderRadius: 10, fontSize: 15,
    border: `1px solid ${T.inboxBorder}`, background: 'transparent', color: T.inboxTitle, cursor: 'pointer',
}
