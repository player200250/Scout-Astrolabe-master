// src/utils/inboxArrowCleanup.ts
//
// 一次性清理（使用者 2026-12-26 決定，回覆〈【問題】收件匣裡有一個箭頭〉）：
// 收件匣改版後畫面不顯示非卡片的東西，收件匣裡唯一的箭頭（書本需要整理 → 手機參考資料）刪掉。
//
// 條件全對才刪，任何一條對不上就不動（交給使用者看）：
// - 收件匣裡的箭頭剛好一個，id 就是當初查到的那個
// - 它的連接資料剛好兩筆：起點接「書本」那張卡、終點接「手機」那張卡，兩張卡都在
// 兩張卡本身不動；刪箭頭時 tldraw 會一併刪掉它的連接資料。
// 刪之前先寫一份硬碟備份（剛備份過被節流也算，備份裡一定還有這個箭頭）。

export const INBOX_ARROW_ID = 'shape:CYfn4Ce0orCMNISgLOhnd'
export const INBOX_ARROW_FROM = 'shape:F1yYhsFs6x3hp-tPOlpkn' // 書本需要整理？電子書和實體書的去留？
export const INBOX_ARROW_TO = 'shape:TR44a1aSRdoFalC-Yhoft' // 手機具有參考資料需要整理傳到PC裡面

type Rec = { id: string; typeName: string; type?: string; fromId?: string; toId?: string; props?: Record<string, unknown> }

export type ArrowCheck = { ok: true; arrowId: string } | { ok: false; reason: string }

export function findInboxArrowToRemove(records: Rec[]): ArrowCheck {
    const shapes = records.filter(r => r.typeName === 'shape')
    const arrows = shapes.filter(r => r.type === 'arrow')
    if (arrows.length === 0) return { ok: false, reason: 'none' }
    if (arrows.length !== 1 || arrows[0].id !== INBOX_ARROW_ID) return { ok: false, reason: `箭頭不只一個或對不上（${arrows.map(a => a.id).join(', ')}）` }
    const binds = records.filter(r => r.typeName === 'binding' && r.fromId === INBOX_ARROW_ID)
    const start = binds.find(b => b.props?.terminal === 'start')
    const end = binds.find(b => b.props?.terminal === 'end')
    if (binds.length !== 2 || start?.toId !== INBOX_ARROW_FROM || end?.toId !== INBOX_ARROW_TO) return { ok: false, reason: '箭頭連的不是那兩張卡' }
    const ids = new Set(shapes.filter(s => s.type === 'card').map(s => s.id))
    if (!ids.has(INBOX_ARROW_FROM) || !ids.has(INBOX_ARROW_TO)) return { ok: false, reason: '兩張卡有一張不在' }
    return { ok: true, arrowId: INBOX_ARROW_ID }
}
