// src/utils/loadBoardSnapshot.ts
//
// 開板時把 DB 的 snapshot 載進 editor。載入這一步會被記進復原紀錄：
// 剛開板就按 Ctrl+Z 會把整塊白板還原成空的，接著被自動存檔寫回 DB。
// 所以載完一定要 clearHistory()。
import { loadSnapshot } from 'tldraw'
import type { Editor } from 'tldraw'

export function loadBoardSnapshot(editor: Editor, snapshot: Parameters<typeof loadSnapshot>[1]): void {
    loadSnapshot(editor.store, snapshot)
    editor.clearHistory()
}
