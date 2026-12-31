# 🚀 Scout Astrolabe

受 Milanote 啟發的 Windows 桌面白板筆記應用：把想法丟進收件匣、在無限畫布上整理，再串到待辦、行事曆與復盤。
使用 React + Electron + tldraw 建構，資料存在本機，不需帳號。

![Version](https://img.shields.io/badge/version-1.17.0-blue)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2B-0078D6?logo=windows)
![License](https://img.shields.io/badge/license-MIT-green)
[![CI](https://github.com/player200250/Scout-Astrolabe-master/actions/workflows/ci.yml/badge.svg)](https://github.com/player200250/Scout-Astrolabe-master/actions/workflows/ci.yml)

---

## 📖 目錄

- [主要功能](#-主要功能)
- [截圖展示](#-截圖展示)
- [安裝](#-安裝)
- [使用說明](#-使用說明)
- [鍵盤快捷鍵](#-鍵盤快捷鍵)
- [技術架構](#-技術架構)
- [技術文件](#-技術文件)
- [開發指南](#-開發指南)
- [常見問題](#-常見問題)
- [版本歷程](#-版本歷程)
- [貢獻指南](#-貢獻指南)
- [授權資訊](#-授權資訊)

---

## ✨ 主要功能

### 🗂️ 白板

- 無限畫布，支援子白板、資料夾、釘選、封存、分頁與白板模板
- **暫存區**：從別處移來的卡片先放左側，準備好再擺上畫布
- 欄位框（Frame）、箭頭、畫筆、磁吸對齊
- 匯出 PNG / PDF / Markdown，JSON 可匯出再匯入

### 📝 11 種卡片

| 卡片 | 說明 |
|------|------|
| 文字 | 富文本；`/` 選單可插入標題、清單、提示框、摺疊區塊、數學式、程式碼 |
| 待辦 | 勾選清單，每項可設到期日、可暫緩 |
| 圖片 | 上傳或 Ctrl+V 貼上，可一次多張，雙擊看大圖 |
| 連結 | 網址預覽；YouTube、Vimeo、Bilibili 可直接播放 |
| 子白板 | 雙擊進入，可多層巢狀 |
| 日記 | 每日日記與週回顧 |
| 標題 | 透明背景大字，用來分區 |
| 便利貼 | 黃、綠、藍、粉、橙 5 色 |
| 表格 | 儲存格直接編輯，Tab / Enter 移動 |
| 色票 | 收集顏色與 HEX 值 |
| 檔案 | 任意格式，雙擊用系統預設程式開啟 |

卡片可設顏色、狀態、優先度與標籤，並用 `[[名稱]]` 互相連結，自動列出反向連結。

### 📥 收件匣（v1.16.0 重新設計）

- 左邊清單、右邊詳情，直接在詳情裡編輯
- 每張卡五種處理：移到白板、轉成任務、延後、保留、刪除，處理完自動跳下一張
- 已處理的卡保留 3 天，可以復原
- 在任何程式裡按 `Ctrl+Shift+Space` 都能快速捕捉

### ✅ 任務與專注

- **任務中心**：彙整所有白板的待辦，可依時間或依資料夾檢視，拖曳改到期日
- **暫緩**：之後才做的事先收起來，週回顧時再決定
- **番茄鐘**：可綁定一項待辦，累計完成的番茄數

### 📔 復盤

- 日記、週回顧、月與年摘要
- 行事曆有日、週、月、年檢視；日與週檢視可把待辦拖進時段

### 🔍 整理與查找

- 命令面板（`Ctrl+K`）、快速切換白板、全域搜尋、篩選
- 跨白板的卡片庫、標籤管理、知識圖譜

### 🖥️ Scout Desktop

常駐桌面的小視窗：時鐘、今日任務、最近白板、快速筆記，另可加上即將到期與資料安全卡片。卡片可自行排列。

### 📱 手機版（PWA）

速記到收件匣、瀏覽白板、勾待辦、改文字。透過**自行設定**的 Supabase 專案與桌面版同步，見 [雲端同步設定](docs/cloud-sync-setup.md) 與 [手機 PWA](docs/mobile-pwa.md)。

### 🔌 Claude Code 連線（MCP）

提供 19 個工具，讓 Claude Code 讀寫白板、卡片、待辦與日記，也看得到畫筆寫的字。預設關閉，只接受本機連線；刪除只會移到垃圾桶。

### 🛡️ 資料安全

- App 內自動備份，另外寫一份到「文件」資料夾
- 垃圾桶保留 14 天，可還原
- 資料安全中心可查看容量與備份狀態

---

## 📸 截圖展示

> 截圖為 v1.17.0，內容是示範資料。

### 白板
![白板](docs/screenshots/board-light.png)

### 深色模式
![深色模式](docs/screenshots/board-dark.png)

### 收件匣
![收件匣](docs/screenshots/inbox.png)

### 任務中心
![任務中心](docs/screenshots/tasks.png)

---

## 📦 安裝

需要 Windows 10（64-bit）或更新版本。

### 下載安裝檔

1. 前往 [Releases](https://github.com/player200250/Scout-Astrolabe-master/releases) 下載 `.exe` 安裝檔
2. 執行安裝程式。安裝檔沒有數位簽章，Windows 若顯示「已保護您的電腦」，點「詳細資訊」→「仍要執行」

> Releases 上的安裝檔可能比原始碼舊。要用最新版本，請從原始碼建置。

### 從原始碼建置

```bash
git clone https://github.com/player200250/Scout-Astrolabe-master.git
cd Scout-Astrolabe-master
npm install
npm run build:win
```

安裝檔會產生在 `release/`。

---

## 📖 使用說明

找不到功能時，按 `Ctrl+K` 打開命令面板搜尋。

### 建立卡片

| 方式 | 說明 |
|------|------|
| 白板空白處右鍵 | 選擇卡片類型 |
| 單鍵快捷鍵 | 例如 `N` 文字、`T` 待辦，見[快捷鍵](#-鍵盤快捷鍵) |
| `Ctrl+V` | 貼上圖片或網址 |
| `Ctrl+Space` | 快速捕捉到收件匣 |

### 整理收件匣

按 `Ctrl+Shift+I` 打開，選一張卡後：

| 按鍵 | 動作 |
|------|------|
| `M` | 移到白板 |
| `T` | 轉成任務 |
| `L` | 延後（到期那天回到清單最上面） |
| `K` | 保留 |
| `D` | 刪除 |

### 日記與週回顧

打開復盤中心（`Ctrl+Shift+C`）。第一次使用時按「建立日誌白板」，或在側邊欄的白板上按右鍵 →「設為 Journal 白板」。

### 匯出與匯入

點白板右上角「匯出／匯入 ▾」。PNG、PDF、Markdown 可選整個白板或選取的卡片；JSON 可再匯入回來。

### 備份與還原

| 備份 | 位置 | 保留 |
|------|------|------|
| App 內備份 | App 資料庫 | 預設 5 份，可選 3 / 5 / 10 / 20 |
| 硬碟備份 | `文件\Scout Astrolabe 備份\` | 最新 24 份，另外每天最後一份保留 30 天 |

硬碟備份約每小時最多一份。從側邊欄的「自動備份」可以還原。

### 連接 Claude Code

1. 在系統匣選單或設定頁打開「允許 Claude Code 連線」
2. 註冊一次（換成你的專案路徑）：

```bash
claude mcp add scout -- node "C:/path/to/Scout-Astrolabe-master/scripts/scout-mcp.mjs"
```

使用時 Scout Astrolabe 必須開著。設計說明見 [ADR 0010](docs/adr/0010-claude-code-mcp-bridge.md)。

---

## ⌨️ 鍵盤快捷鍵

App 內按 `?` 或 `Ctrl+/` 可隨時查看。

### 面板與導航

| 快捷鍵 | 功能 |
|--------|------|
| `Ctrl+K` | 命令面板 |
| `Ctrl+P` | 快速切換白板 |
| `Ctrl+F` | 搜尋卡片 |
| `Ctrl+Space` | 快速捕捉 |
| `Ctrl+Shift+I` 或 `Ctrl+Shift+E` | 收件匣 |
| `Ctrl+Shift+O` | 所有白板 |
| `Ctrl+Shift+C` | 復盤中心 |
| `Ctrl+Shift+G` | 知識圖譜 |
| `Ctrl+Shift+L` | 卡片庫 |
| `Ctrl+Shift+T` | 垃圾桶 |

### 全域（在其他程式裡也能用）

| 快捷鍵 | 功能 |
|--------|------|
| `Ctrl+Shift+Space` | 快速捕捉 |
| `Ctrl+Alt+D` | Scout Desktop |

### 新增卡片

| 快捷鍵 | 功能 |
|--------|------|
| `N` / `Shift+N` | 文字 / 標題 |
| `T` / `Shift+T` | 待辦 / 表格 |
| `S` | 便利貼 |
| `L` | 連結 |
| `I` | 圖片 |

### 工具與檢視

| 快捷鍵 | 功能 |
|--------|------|
| `V` / `H` | 選取 / 手掌 |
| `A` / `P` / `E` | 箭頭 / 畫筆 / 橡皮擦 |
| `Ctrl++` / `Ctrl+-` | 放大 / 縮小 |
| `Ctrl+0` | 縮放 100% |
| `Ctrl+Shift+F` | 看全部，或看選取的卡片（右下角也有縮放按鈕） |

### 編輯

| 快捷鍵 | 功能 |
|--------|------|
| `Ctrl+Z` | 復原（在卡片裡打字時，只退回剛打的字） |
| `Ctrl+Shift+Z` 或 `Ctrl+Y` | 重做 |
| `Ctrl+A` / `Ctrl+C` / `Ctrl+V` | 全選 / 複製 / 貼上 |
| `Ctrl+D` | 複製選取的卡片 |
| `Delete` | 刪除選取 |
| `Esc` | 取消選取 |
| 方向鍵 / `Shift`+方向鍵 | 微移 1px / 10px |

日記頁面內可用 `Ctrl+←`、`Ctrl+→` 切換前後一天。

---

## 🏗️ 技術架構

| 層 | 技術 |
|----|------|
| 桌面 | Electron 37 |
| 前端 | React 19、TypeScript 5.8、Vite 7 |
| 畫布 | tldraw 3 |
| 編輯器 | TipTap 2、KaTeX、lowlight |
| 資料 | Dexie（IndexedDB）；圖片與檔案另存實體檔 |
| 同步（選用） | Supabase |
| 視覺化 / 匯出 | react-force-graph-2d、jsPDF |
| 測試 | Vitest、Testing Library |

### 專案結構

```
Scout-Astrolabe-master/
├── main.js / preload.js            # Electron 主程序與安全橋接
├── desktopWindow.js                # Scout Desktop 視窗
├── mcpServer.js / mcpRules.js      # Claude Code 連線（主程序端）
├── scripts/scout-mcp.mjs           # MCP server（stdio）
├── src/
│   ├── App.tsx                     # 根元件
│   ├── db.ts                       # Dexie 實例與型別
│   ├── components/                 # 畫面元件
│   │   ├── card-shape/             # 卡片 shape 與各類型內容
│   │   ├── inbox/                  # 收件匣
│   │   ├── calendar/  review/      # 行事曆、復盤
│   │   ├── knowledge-graph/        # 知識圖譜
│   │   └── ui/                     # 共用元件
│   ├── hooks/                      # 狀態與行為
│   ├── utils/                      # 純函式與資料處理
│   ├── platform/                   # 桌面與瀏覽器的差異封裝
│   ├── desktop/                    # Scout Desktop 畫面
│   ├── mobile/                     # 手機 PWA
│   ├── sync/                       # 雲端同步
│   └── theme/                      # 色彩 token
├── mobile/                         # PWA 入口與圖示
├── supabase/schema.sql             # 雲端資料表與權限
└── docs/                           # 技術文件
```

---

## 📚 技術文件

完整索引見 [`docs/README.md`](docs/README.md)。

| 主題 | 文件 |
|------|------|
| 架構 | [系統架構](docs/architecture.md)、[資料模型](docs/data-model.md)、[狀態與事件](docs/state-and-events.md)、[Electron IPC](docs/electron-ipc.md) |
| 卡片與編輯 | [卡片規格](docs/card-shape-spec.md)、[tldraw Snapshot](docs/tldraw-snapshot.md)、[富文字編輯器](docs/rich-text-editor.md)、[搜尋與連結](docs/search-and-links.md) |
| 資料 | [資料安全](docs/data-safety.md)、[匯入匯出與備份](docs/import-export-backup.md)、[垃圾桶](docs/trash-lifecycle.md) |
| 同步與手機 | [雲端同步設定](docs/cloud-sync-setup.md)、[手機 PWA](docs/mobile-pwa.md) |
| 開發 | [建置與發布](docs/build-and-release.md)、[測試策略](docs/testing-strategy.md)、[架構決策紀錄](docs/adr/) |

---

## 🛠️ 開發指南

CI 使用 Node.js 22，建議用相同版本。

| 指令 | 用途 |
|------|------|
| `npm run electron-dev` | 啟動桌面版開發模式 |
| `npm run dev` | 只啟動網頁部分（不含 Electron） |
| `npm run dev:mobile` | 手機版開發模式 |
| `npm test` | 執行單元測試 |
| `npm run lint` | 檢查程式碼風格 |
| `npm run build` | 型別檢查並建置 |
| `npm run build:win` | 建置 Windows 安裝檔 |

---

## ❓ 常見問題

**Q: 我的資料存在哪裡？**
A: 在 `%APPDATA%\Scout-Astrolabe\`，硬碟備份在 `文件\Scout Astrolabe 備份\`。解除安裝不會刪除這些資料。

**Q: 資料會上傳嗎？**
A: 預設不會。只有自行設定並登入雲端同步後，才會上傳到你自己的 Supabase 專案。

**Q: 沒有網路能用嗎？**
A: 可以。只有網址預覽、影片播放與雲端同步需要網路。

**Q: 需要手動存檔嗎？**
A: 不用，停止編輯約 0.5 秒後會自動儲存。

**Q: 影片無法播放？**
A: 先確認網路連線；有些影片被創作者限制嵌入。

**Q: 如何再看一次新手導覽？**
A: 側邊欄底部的「工具」（扳手圖示）→「使用導覽」。

---

## 🎯 版本歷程

| 版本 | 重點 |
|------|------|
| 1.17 | Claude Code 看得到白板畫面與手寫字、打字中的 Ctrl+Z、日期標籤與紅字更清楚 |
| 1.16 | 收件匣重新設計 |
| 1.15 | 側邊欄精簡、任務中心依資料夾 |
| 1.14 | 待辦暫緩 |
| 1.12 | 白板暫存區、工具列移到下方 |
| 1.8 | 番茄鐘、週回顧、行事曆串接 |
| 1.7 | Claude Code 連線（MCP） |
| 1.5 | Scout Desktop |
| 1.4 | 硬碟備份 |
| 1.2 | 手機 PWA 與雲端同步 |

完整內容見 [CHANGELOG.md](CHANGELOG.md)。

---

## 🤝 貢獻指南

歡迎提交 [Issue](https://github.com/player200250/Scout-Astrolabe-master/issues) 或 Pull Request。送出前請先執行 `npm test`、`npm run lint` 與 `npm run build`。

Commit 訊息格式為 `類型(範圍): 說明`，例如 `fix(task): 修正截止日標籤顏色`。常用類型：`feat`、`fix`、`docs`、`refactor`、`test`、`chore`。

---

## 📄 授權資訊

本專案採 MIT License，© 2024 player200250。

第三方套件各依其授權。請特別注意 **tldraw** 使用自己的 [tldraw license](https://github.com/tldraw/tldraw/blob/main/LICENSE.md)，不是 MIT 或 Apache；散布或商用前請先閱讀其條款。

| 套件 | 授權 |
|------|------|
| Electron、React、Vite、TipTap、jsPDF、KaTeX、Supabase JS、react-force-graph-2d、dnd kit | MIT |
| Dexie | Apache 2.0 |
| DOMPurify | MPL 2.0 或 Apache 2.0 |
| Lucide | ISC |
| tldraw | tldraw license |

---

## 🙏 致謝

**Milanote**（設計靈感）、**tldraw**（畫布引擎）、**TipTap**（富文本編輯器）、**Electron**（桌面框架）
