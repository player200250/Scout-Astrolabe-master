// src/utils/pendingEdits.ts
//
// 「打到一半、還沒寫進白板」的輸入（例：待辦卡的新項目，按 Enter 前只在輸入框裡）。
// 切換白板時，卡片的 cleanup 和存檔的 cleanup 誰先跑看元件怎麼擺，兩種都要接得住：
// - 存檔先跑：useBoardAutosave 取 snapshot 之前，主動叫登記的人先寫進去（commitPendingEdits）。
// - 卡片先跑：卡片寫進 store 了，但 tldraw 的變更通知排在下一個 rAF，存檔那邊還不知道有變更、
//   會以為沒東西要存 ⇒ 卡片寫完要自己講一聲（markUnsaved）。

/** 把打到一半的內容寫進 store；有寫東西回 true */
type CommitFn = () => boolean

const pending = new Map<CommitFn, object>()
const unsaved = new WeakSet<object>()

/** 剛寫進 store、但變更通知可能還沒到存檔那邊 */
export function markUnsaved(store: object): void {
    unsaved.add(store)
}

/** 登記；回傳取消登記的函式。store 用來分辨是哪一塊白板 */
export function registerPendingEdit(store: object, commit: CommitFn): () => void {
    pending.set(commit, store)
    return () => { pending.delete(commit) }
}

/** 寫掉這塊白板所有打到一半的內容；有寫，或有人 markUnsaved 過，就回 true */
export function commitPendingEdits(store: object): boolean {
    let changed = unsaved.delete(store)
    for (const [commit, owner] of [...pending]) {
        if (owner !== store) continue
        try {
            if (commit()) changed = true
        } catch (err) {
            console.error('[autosave] 打到一半的內容寫入失敗', err)
        }
    }
    unsaved.delete(store) // 上面 commit 時又標記的，這次一起算
    return changed
}
