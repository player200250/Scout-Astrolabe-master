# ADR 0010：Claude Code 經 MCP 讀寫白板，寫入一律回到主視窗執行

## 狀態

草案（2026-11-07），待使用者拍板。分支 `feat/mcp-bridge`。
沿用 [0009 Scout Desktop](0009-scout-desktop-scope.md) 的「主視窗唯一寫入者」原則。

---

## 背景

目前 Claude Code 改白板靠 CDP 遠端操控視窗（`--remote-debugging-port`、找 React fiber 拿 editor）。問題：

- 只能在 `ELECTRON_PROD_TEST` 開的實例做，安裝版沒有 debug port。
- 腳本每次現寫，座標、時序、選擇器都踩過坑（見 run-desktop skill）。
- 直寫 IndexedDB 會被開著的板自動存檔蓋掉（記憶 gotcha_seed_cards_autosave）。

---

## 決策

**三段式：Claude Code ⇄ stdio MCP 橋接腳本 ⇄ main process 本機 HTTP ⇄ 主視窗 renderer 執行。**

```
claude ──stdio──▶ scripts/scout-mcp.js ──HTTP 127.0.0.1──▶ main.js ──IPC──▶ 主視窗（唯一寫入者）
```

1. **main 只轉送，不碰資料**。收到請求 → 驗 token → 白名單檢查 → `webContents.send('mcp:request')` → 等 renderer 回 `mcp:response`（逾時 10 秒）。
2. **renderer 用既有的 handler 執行**（例如新增卡片走 `handleAddCardToInbox`），與手動操作同一條路，所以自動存檔、雲端同步、復原都照常。
3. **只綁 `127.0.0.1`、隨機 port、隨機 token**；兩者寫在 userData 的 `mcp-endpoint.json`，橋接腳本每次讀它。App 沒開 ⇒ 工具回「Scout 沒有開」，不會偷偷啟動。
4. **預設關閉**，托盤選單勾「允許 Claude Code 連線」才啟用（存 electron-store `mcpEnabled`）。
6. **請求排隊、一次一個**（`useMcpBridge`）：寫入 handler 從 React state 算新 snapshot，連續兩次寫同一塊板時，第二次要等第一次的 `setBoards` 生效，否則會拿舊 snapshot 蓋掉第一次。
5. **不提供永久刪除**（v2 起可以移到垃圾桶，見下表）。白名單：

| 工具 | 讀/寫 | 內容 |
|---|---|---|
| `list_boards` | 讀 | 白板名稱、id、資料夾、最後修改 |
| `read_board` | 讀 | 一塊板上的卡片：id、型別、標題、純文字（不含圖片） |
| `search_cards` | 讀 | 全域搜尋，回卡片＋所在白板 |
| `list_todos` | 讀 | 待辦：今日／逾期／全部，含到期日與勾選狀態 |
| `add_to_inbox` | 寫 | 在收件匣新增一張文字卡 |
| `set_todo_checked` | 寫 | 勾／取消勾一項待辦 |
| `set_todo_due` | 寫 | 改一項待辦的到期日 |
| `set_todo_paused` | 寫 | 暫緩／恢復一項待辦（2026-12 新增；`list_todos` 加 `paused` filter，open 不含暫緩） |
| `read_card` | 讀 | （v2）單張卡全文，保留換行、不截斷 |
| `list_trash` | 讀 | （2026-12 新增）垃圾桶：卡片（最新 100 張）附原白板、預覽、到期時間、能否 `restore_card` 與原因；另列垃圾桶裡的白板 |
| `view_board` | 讀 | （v1.17.0）把白板畫成 PNG，用來讀手寫字；可給 `region` 放大。在記憶體裡另開唯讀副本畫，不碰畫面上的 editor |
| `write_journal` | 寫 | （v2）寫某天的日記；那天已有日記必須指定 `replace`／`append`，否則拒絕 |
| `trash_card` | 寫 | （v2）把一張卡移到垃圾桶，可從垃圾桶還原 |
| `add_todo_card` | 寫 | （v3）在任一白板（不給＝收件匣）建一張 1–50 項的待辦卡；不收日誌板、主頁 |
| `add_todo_item` | 寫 | （v3）在既有待辦卡最後追加一項；只新增，不改不刪既有項目 |
| `update_card` | 寫 | （v4）改文字卡／便利貼／標題卡的內容、待辦卡的標題；`replace`（預設）或 `append`；日記卡與其他型別拒絕 |
| `move_card` | 寫 | （v4）把卡搬到另一塊白板，進目標板暫存區（收件匣例外，直接上畫布）；不收資料夾、主頁、日誌板、封存、垃圾桶；日記卡不搬 |
| `create_board` | 寫 | （v4）建空白板，可放進既有資料夾（名稱或 id）；同名自動加編號；不切換使用者正在看的板 |
| `restore_card` | 寫 | （v4）把垃圾桶裡的卡放回原白板（`trash_card` 的反悔）；原白板在垃圾桶就拒絕 |

v2（2026-11-26）：讓 Claude Code 寫日記、整理收件匣時不必先關掉正式版。寫入照樣走主視窗既有 handler
（`handleSaveJournal`、`handleTrashCard`）。`write_journal` 寫完會發 `journal-written-externally`，
復盤中心若正開著那天、且沒有未存的編輯，就重新讀內容，避免使用者下一次打字用舊內容蓋掉。

v3（2026-12-02）：讓 Claude 能建真正的待辦（任務中心、行事曆看得到）。建卡沿用 `appendQuickCaptureCard`
（與收件匣速記、手機同一份）；目標板正開著時，`quick-capture-card` 事件帶 `boardId` 讓那塊板的 editor
即時建同一張卡。順便把讀取工具回傳的到期日 `""` 統一成 `null`（只改回傳值、不改資料）。

v4（2026-12-11，分支 `feat/mcp-v4`）：補「改既有卡片」。`update_card` 由 `planCardUpdate` 算好要存的
`props.text`（文字卡是 HTML，純文字轉段落；便利貼存純文字；標題卡與待辦標題單行、≤200 字），
再交 `handleUpdateCardText`（`useCardEdits`）寫 snapshot 並發 `update-shape-props-in-editor`——同 `set_todo_*`，
開著的板 editor 即時跟上、可 Ctrl+Z。日記卡導去 `write_journal`（它有覆寫保護）。
已知取捨：文字卡 `replace` 會把原有粗體、清單等格式攤平成段落，工具說明有寫，要保留就用 `append`。

`move_card` 走手動「移到白板」同一個 `handleMoveCardsToBoard`，卡片 id 不變、進目標板暫存區。兩處調整：
(1) 目標板不在就整個不動（以前照樣從來源刪掉，卡會消失）；(2) 收件匣可當目標、卡直接上畫布（收件匣沒有暫存區），
搬錯了才搬得回去。MCP 搬完會清掉兩塊板 editor 的復原紀錄（`clearHistory`）：否則在來源板 Ctrl+Z 會把卡叫回來、
目標還有一份；在目標板 Ctrl+Z 則兩邊都沒有。反悔＝再 `move_card` 一次。手動「移到白板」維持原行為。

`create_board` 走 `handleCreateBoard`，多收選填的 `folderId` 一次寫入（分開再呼叫 `handleSetFolder` 會拿到
還沒有新板的 boards 而失敗）。資料夾比對只看資料夾（「專案文件」同時是白板與資料夾名稱）；找不到不自動建，
同名多個要求給 id。紀錄只記新白板 id，不記名稱。

`restore_card` 用 `handleRestoreTrashedCard`（合成層，同 `handleTrashCard` 跨 snapshot 與 deletedCards）：
先把 shape 寫回原白板 snapshot、再刪垃圾桶記錄（中途失敗卡還在垃圾桶）；原父層不在就掛到頁面。
**沒有沿用垃圾桶面板的還原**：那條路只發 `restore-deleted-card` 給開著的 editor，原白板沒開著時記錄被刪、
卡卻沒寫回任何地方（既有問題，另案）。開著的板照樣收這個事件即時建出來，並清掉復原紀錄——
否則 Ctrl+Z 會把剛救回的卡刪掉，而且這次不進垃圾桶。

每次寫入在 userData 的 `mcp-log.jsonl` 留一行（時間、工具、目標 id），方便事後查。

---

## 驗收標準

1. 安裝版開著、開關打開：`claude mcp list` 顯示 scout 已連線。
2. 四個讀取工具的結果與畫面一致（抽一塊板、任務中心逾期數＝首頁「逾期」數）。
3. `add_to_inbox` 後：首頁收件匣立刻看得到；**重開 App 後仍在**。
4. `set_todo_checked`／`set_todo_due` 後切走再切回該板仍保留；**該板正開著時**能 Ctrl+Z 復原（沒開著的板沒有 editor、沒有復原紀錄，要改回就再呼叫一次）。
5. App 關著、開關關著、token 錯：都回清楚的錯誤，不寫任何東西。
6. 打包前先升版號、補 CHANGELOG；`npm test` 全綠、`npm run build` 通過。

## 不做（之後再說）

- App 內嵌終端機、App 內 AI 助手（11/07 使用者決定延後）。
- 永久刪除、清空垃圾桶、批次刪除、刪除白板（任何無法復原的操作）。
- rename_board／trash_board（v4 先不做）。
