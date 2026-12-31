// src/utils/inboxLog.ts
//
// 收件匣「已處理」紀錄（開發 5 第一期）：哪張卡、何時、去了哪裡。
// 「移到白板」「刪除」之後卡片已經不在收件匣，清單要顯示它、要能復原，就得另外記。
// 只留 PROCESSED_KEEP_DAYS 天；過期只刪紀錄，卡片本身不受影響。

import { db } from '../db'
import { PROCESSED_KEEP_MS } from './inboxModel'

export type InboxLogAction = 'moved' | 'task' | 'deleted'

export interface InboxLogEntry {
    id: string
    shapeId: string
    action: InboxLogAction
    at: number
    title: string
    type: string
    /** moved：目標白板 */
    targetBoardId?: string
    targetBoardName?: string
    /** moved：搬走當下的內容指紋，復原前比對目標白板上的卡有沒有被改過 */
    fingerprint?: string
    /** task：轉成任務前的 props，復原時換回去 */
    propsBefore?: Record<string, unknown>
}

const table = () => db.table<InboxLogEntry, string>('inboxLog')

export async function addInboxLog(entry: Omit<InboxLogEntry, 'id'>): Promise<InboxLogEntry> {
    const full = { ...entry, id: `il_${entry.at}_${Math.random().toString(36).slice(2, 8)}` }
    await table().put(full)
    return full
}

/** 還在保留期內的紀錄（新的在前）；順手刪掉過期的 */
export async function loadInboxLog(now = Date.now()): Promise<InboxLogEntry[]> {
    const cutoff = now - PROCESSED_KEEP_MS
    await table().where('at').below(cutoff).delete()
    const rows = await table().where('at').aboveOrEqual(cutoff).toArray()
    return rows.sort((a, b) => b.at - a.at)
}

export async function removeInboxLog(id: string): Promise<void> {
    await table().delete(id)
}
