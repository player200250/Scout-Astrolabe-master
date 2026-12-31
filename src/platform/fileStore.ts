// src/platform/fileStore.ts
//
// 「檔案卡附件」的平台薄接縫（roadmap-mobile S0(a) 的 src/platform/ 接縫之一）。
// 桌面走 window.electronAPI：把使用者選的檔案複製進 userData/files/（UUID 命名）、
// 以系統程式開啟、刪除。userData/files/ 同時放圖片卡與檔案卡的實體檔，故「刪檔」是
// 通用操作（deleteStoredFile）——imageStore.deleteImage 也委派到這裡＝單一真相來源。
// web/PWA 無檔案系統：canAttachFile 回 false（UI 隱藏上傳入口）、開檔/刪檔 no-op、
// 選檔回 null。比照 imageStore.ts / linkOpener.ts / linkPreview.ts。
import type { InboxPickedFile } from '../electron-api'

/** 選檔並複製進 userData/files/ 後回傳的 metadata（對應 electronAPI.selectAndCopyFile）。 */
export interface FilePickResult {
    storedName: string
    originalName: string
    size: number
    ext: string
}

/** 目前平台是否支援「選檔上傳」（＝有 Electron 檔案 IPC）。web 端回 false，UI 據此隱藏上傳入口。 */
export function canAttachFile(): boolean {
    return !!window.electronAPI?.selectAndCopyFile
}

/** 開系統選檔器、把選取檔複製進 userData/files/，回 metadata；取消或無 API 回 null。 */
export async function selectAndCopyFile(): Promise<FilePickResult | null> {
    const api = window.electronAPI
    if (!api?.selectAndCopyFile) return null
    return api.selectAndCopyFile()
}

/** 收件匣能不能「上傳檔案」（多選）：手機／網頁沒有這個功能時隱藏 */
export function canPickInboxFiles(): boolean {
    return typeof window !== 'undefined' && !!window.electronAPI?.selectFilesForInbox
}

/** 收件匣「上傳檔案」：可以一次選多個；取消或不支援回 []。圖片只回 bytes，由呼叫端走圖片存檔流程 */
export async function selectFilesForInbox(): Promise<InboxPickedFile[]> {
    const api = window.electronAPI
    if (!api?.selectFilesForInbox) return []
    return api.selectFilesForInbox()
}

/** 收件匣拖進來的一般檔案：存進 files 資料夾。不支援回 null */
export async function saveDroppedFile(file: File): Promise<FilePickResult | null> {
    const api = window.electronAPI
    if (!api?.saveFileBytes) return null
    return api.saveFileBytes(await file.arrayBuffer(), file.name)
}

/** 以系統預設程式開啟 userData/files/ 中的檔案（檔案卡雙擊）。回傳有沒有打開；沒有 API（手機）＝false */
export async function openStoredFile(storedName: string): Promise<boolean> {
    try {
        return (await window.electronAPI?.openFile?.(storedName)) ?? false
    } catch (err) {
        console.error('fileStore.openStoredFile 失敗:', err)
        return false
    }
}

/** 刪除 userData/files/ 中的實體檔（圖片卡與檔案卡共用）。無 API 時 no-op。 */
export function deleteStoredFile(storedName: string): void {
    window.electronAPI?.deleteFile?.(storedName)
}

/** userData/files/ 內一個實體檔的 metadata（不含內容）。 */
export interface StoredFileInfo {
    name: string
    size: number
    /** 最後修改時間（epoch ms）。用來保護「剛存進來、參照還沒寫回 DB」的新檔。 */
    mtimeMs: number
}

/** 目前平台是否能列出實體檔（＝有 N10 的 listStoredFiles IPC）。web/舊版 preload 回 false。 */
export function canListStoredFiles(): boolean {
    return !!window.electronAPI?.listStoredFiles
}

/** 列出 userData/files/ 內所有實體檔的 metadata；無 API 時回空陣列。 */
export async function listStoredFiles(): Promise<StoredFileInfo[]> {
    const api = window.electronAPI
    if (!api?.listStoredFiles) return []
    try {
        return await api.listStoredFiles()
    } catch (err) {
        console.error('fileStore.listStoredFiles 失敗:', err)
        return []
    }
}
