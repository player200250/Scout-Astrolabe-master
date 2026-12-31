// src/hooks/useBoardAutosave.ts
//
// 白板自動存檔的生命週期（P0 修復 2，從 WhiteboardTools 抽出）。
//
// ── 規則 ──────────────────────────────────────────────────────────────
// 1. 編輯後 debounce 500ms 才存（不改成每次變更就寫）。
// 2. **卸載時有待存的變更 ⇒ 立刻存，而不是丟掉。** 白板以 `key={board.id}` 掛載，
//    每次切換白板都會卸載；以前 cleanup 只 clearTimeout，切板前 0.5 秒內的編輯就沒了。
//    日記編輯器（JournalCardEditor 的 flushPending）修過同一類問題。
// 3. 每次存檔都帶 boardId——卸載時 App 的 activeBoardId 已經換成下一塊板，
//    不能再靠「目前白板」推斷要寫進哪一塊。
// 4. 縮圖是非同步的（要等 PNG 匯出）：等縮圖期間若又有更新的存檔開始，舊的那次直接放棄，
//    不會用舊 snapshot 蓋掉新的。
// 5. 收到 `flush-pending-board-save`（還原備份前）就立刻寫掉待存變更：還原交易排在這次寫入之後，
//    還原成功不會被卸載補存蓋回；還原失敗時這段編輯也已經存好。
// 6. **縮圖不能擋住存檔。** 視窗藏起來（收進托盤、最小化）時 renderer 不畫圖，PNG 匯出可能永遠不回來；
//    以前每次存檔都 await 它 ⇒ 之後所有存檔一起卡住（MCP 在背景改開著的白板時踩到）。
//    現在：視窗看不見就不產縮圖（沿用舊的）；看得見也最多等 THUMBNAIL_TIMEOUT_MS，逾時照樣存。
// 7. **視窗看不見時，tldraw 根本不會通知變更。** store.listen 的回呼排在 requestAnimationFrame 上，
//    視窗藏起來 rAF 不跑 ⇒ 背景裡（MCP、事件）對 editor 的改動，要等視窗再出現才會觸發存檔（12/14 實機量到）。
//    平常沒事（視窗一出現就補存），但「藏著就結束 App／切板」會漏 ⇒ 看不見時的補存一律直接存，不看 dirty；
//    視窗要藏起來那一刻也先把待存的寫掉。
// 8. **切板、關閉、還原前，先把打到一半的輸入寫進 store**（utils/pendingEdits）。視窗只是藏起來時不做：
//    使用者切去別的程式再回來，打到一半的新項目不該自己送出。
import { useEffect, useRef } from 'react'
import type { TLEditorSnapshot } from 'tldraw'
import { onAppEvent } from '../utils/appEvents'
import { commitPendingEdits } from '../utils/pendingEdits'

export const AUTOSAVE_DEBOUNCE_MS = 500
export const THUMBNAIL_TIMEOUT_MS = 3000

/** 縮圖最多等 ms；逾時或失敗回 undefined（＝保留現有縮圖），不讓存檔卡在它身上 */
function thumbnailWithin(get: () => Promise<string | null | undefined>, ms: number): Promise<string | null | undefined> {
    return new Promise(resolve => {
        const t = setTimeout(() => resolve(undefined), ms)
        get().then(
            v => { clearTimeout(t); resolve(v) },
            () => { clearTimeout(t); resolve(undefined) },
        )
    })
}

/** tldraw store 中本 hook 用到的最小介面（測試可用假的） */
export interface AutosaveStore {
    listen: (cb: () => void, opts: { scope: 'document' }) => () => void
}

export interface UseBoardAutosaveOptions {
    store: AutosaveStore | null | undefined
    boardId: string
    /** 同步取得目前 snapshot */
    getSnapshot: () => TLEditorSnapshot
    /** 寫入；thumbnail 傳 undefined＝保留現有縮圖 */
    onSave: (snapshot: TLEditorSnapshot, thumbnail: string | null | undefined, boardId: string) => void
    /** 一般 debounce 存檔時要不要附帶縮圖（回 undefined＝這次不產）。卸載補存時不呼叫。 */
    getThumbnail?: () => Promise<string | null | undefined>
}

export function useBoardAutosave({ store, boardId, getSnapshot, onSave, getThumbnail }: UseBoardAutosaveOptions): void {
    // 全部走 ref：父元件每次 render 都會給新的函式，不能讓它們重建 listener 而取消計時器
    const latest = useRef({ boardId, getSnapshot, onSave, getThumbnail })
    latest.current = { boardId, getSnapshot, onSave, getThumbnail }

    useEffect(() => {
        if (!store) return
        let timer: ReturnType<typeof setTimeout> | null = null
        let dirty = false
        let seq = 0   // 每取一次 snapshot 就 +1；非同步完成時若已不是最新就放棄

        const commit = (snapshot: TLEditorSnapshot, thumbnail: string | null | undefined) => {
            const { onSave: save, boardId: id } = latest.current
            try {
                save(snapshot, thumbnail, id)
            } catch (err) {
                console.error('[autosave] 白板存檔失敗', err)
            }
        }

        /** 取 snapshot 失敗（例如 editor 已釋放）時回 null，呼叫端放棄這次存檔並記錄 */
        const takeSnapshot = (): TLEditorSnapshot | null => {
            try {
                return latest.current.getSnapshot()
            } catch (err) {
                console.error('[autosave] 取得白板 snapshot 失敗，這次未存檔', err)
                return null
            }
        }

        const runDebounced = async () => {
            timer = null
            if (!dirty) return
            dirty = false
            const snapshot = takeSnapshot()
            if (!snapshot) return
            const mySeq = ++seq
            let thumbnail: string | null | undefined = undefined
            const getThumb = latest.current.getThumbnail
            if (getThumb && document.visibilityState !== 'hidden') {
                thumbnail = await thumbnailWithin(getThumb, THUMBNAIL_TIMEOUT_MS)
            }
            if (mySeq !== seq) return   // 等縮圖期間已有更新的存檔，舊的不寫
            commit(snapshot, thumbnail)
        }

        /** 立刻寫掉待存變更（不等縮圖）。卸載、離開頁面時用。 */
        const flush = () => {
            if (timer) { clearTimeout(timer); timer = null }
            // 看不見時 dirty 不可信（規則 7）：寧可多寫一次
            if (!dirty && document.visibilityState !== 'hidden') return
            dirty = false
            const snapshot = takeSnapshot()
            if (!snapshot) return
            ++seq   // 讓還在等縮圖的舊存檔放棄
            commit(snapshot, undefined)
        }

        /** 真的要離開這塊板：連打到一半的輸入一起存（規則 8） */
        const flushAll = () => {
            if (commitPendingEdits(store)) dirty = true
            flush()
        }

        const offStore = store.listen(() => {
            dirty = true
            if (timer) clearTimeout(timer)
            timer = setTimeout(() => { void runDebounced() }, AUTOSAVE_DEBOUNCE_MS)
        }, { scope: 'document' })

        const offFlushEvent = onAppEvent('flush-pending-board-save', () => flushAll())
        // 關閉視窗／重新載入：盡力而為（IndexedDB 寫入在頁面卸載時不保證完成）
        window.addEventListener('pagehide', flushAll)
        const onVisibility = () => { if (document.visibilityState === 'hidden' && dirty) flush() }
        document.addEventListener('visibilitychange', onVisibility)

        return () => {
            offStore()
            offFlushEvent()
            window.removeEventListener('pagehide', flushAll)
            document.removeEventListener('visibilitychange', onVisibility)
            flushAll()
        }
    }, [store])
}
