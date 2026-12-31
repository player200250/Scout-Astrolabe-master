// src/utils/openFileCard.ts
import { openStoredFile } from '../platform/fileStore'
import { showToast } from './toast'

/** 打開檔案卡的檔案；檔案不見或打不開要說，不能雙擊了沒反應 */
export async function openFileCard(storedName: string): Promise<void> {
    if (!(await openStoredFile(storedName))) showToast('打不開這個檔案：可能已經不在了，或電腦沒有能開它的程式', 'error')
}
