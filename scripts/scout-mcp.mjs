#!/usr/bin/env node
// scripts/scout-mcp.mjs — Claude Code 的 MCP server（stdio），把工具呼叫轉給開著的 Scout Astrolabe
//
// Claude Code ──stdio──▶ 這支 ──HTTP 127.0.0.1──▶ mcpServer.js（main process）──▶ 主視窗
//
// 註冊一次就好：
//   claude mcp add scout -- node "C:/Users/win11/Desktop/Scout-Astrolabe-master/scripts/scout-mcp.mjs"
//
// 這支不碰資料，只讀 userData/mcp-endpoint.json 拿 port 與 token。零依賴：MCP 的 stdio 傳輸
// 就是一行一則 JSON-RPC，自己處理比多裝一個 SDK 簡單。見 docs/adr/0010-claude-code-mcp-bridge.md。

import fs from 'fs';
import path from 'path';
import os from 'os';
import readline from 'readline';

const SERVER_INFO = { name: 'scout-astrolabe', version: '1.4.0' };
const FALLBACK_PROTOCOL = '2025-06-18';
const ENDPOINT_FILE = path.join(process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'), 'Scout-Astrolabe', 'mcp-endpoint.json');
const NOT_RUNNING = 'Scout Astrolabe 沒有開，或托盤選單裡「允許 Claude Code 連線」沒有勾。請使用者打開後再試。';

const id = { type: 'string' };
const TOOLS = [
  {
    name: 'list_boards',
    description: '列出所有白板（不含垃圾桶）：id、名稱、種類（board／folder／inbox／journal／home）、所在資料夾、卡片數、最後修改時間。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'read_board',
    description: '讀一塊白板上的所有卡片：cardId、型別、純文字內容（每張最多 2000 字）、標籤；待辦卡另附每一項的 todoId、文字、是否勾選、到期日。有畫筆筆跡時附 drawings，手寫內容要用 view_board 看。',
    inputSchema: { type: 'object', properties: { boardId: id }, required: ['boardId'] },
  },
  {
    name: 'view_board',
    description: '把白板畫成圖片來看（唯讀，不影響使用者的畫面；沒打開的白板也行）。用來讀畫筆手寫的字、箭頭與排列位置——read_board 讀不到這些。卡片只畫框和標題，圖片卡只標「圖片」；卡片全文請用 read_board。先不給 region 看整塊，字太小就給 region 放大：回傳的 region 是這張圖涵蓋的白板範圍、scale 是縮放倍率，白板座標 = region.x + 圖上 x ÷ scale（y 同理）。',
    inputSchema: {
      type: 'object',
      properties: {
        boardId: id,
        region: {
          type: 'object',
          description: '選填，只看這個範圍（白板座標）；寬約 2000 時手寫字很清楚',
          properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } },
          required: ['x', 'y', 'w', 'h'],
        },
      },
      required: ['boardId'],
    },
  },
  {
    name: 'search_cards',
    description: '全域搜尋卡片內容與標籤（不分大小寫），回傳最多 50 筆：所在白板、cardId、型別、內容片段。',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: '關鍵字' } }, required: ['query'] },
  },
  {
    name: 'list_todos',
    description: '列出待辦項目，依到期日排序（最多 200 筆）。filter：overdue＝逾期未完成、today＝今天到期未完成、open＝所有未完成（預設）、paused＝暫緩中（⏸）、all＝全部。open／overdue／today 不含暫緩項目；每項附 paused。',
    inputSchema: { type: 'object', properties: { filter: { type: 'string', enum: ['overdue', 'today', 'open', 'paused', 'all'] } } },
  },
  {
    name: 'list_trash',
    description: '列出垃圾桶：卡片（最新的在前，最多 100 張）附原白板、型別、預覽（截斷，不是全文）、丟掉時間、到期時間（14 天後自動清掉）、能不能用 restore_card 還原與原因；另列垃圾桶裡的白板（只能請使用者從垃圾桶面板還原）。用來找使用者手動丟掉的卡。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'add_to_inbox',
    description: '在收件匣新增一張文字卡（純文字，換行會分段）。回傳新卡的 cardId。',
    inputSchema: { type: 'object', properties: { text: { type: 'string', description: '卡片內容，最多 5000 字' } }, required: ['text'] },
  },
  {
    name: 'set_todo_checked',
    description: '勾選或取消勾選一個待辦項目。boardId／cardId／todoId 從 list_todos 或 read_board 取得。',
    inputSchema: {
      type: 'object',
      properties: { boardId: id, cardId: id, todoId: id, checked: { type: 'boolean' } },
      required: ['boardId', 'cardId', 'todoId', 'checked'],
    },
  },
  {
    name: 'set_todo_due',
    description: '改一個待辦項目的到期日。dueDate 用 YYYY-MM-DD；給 null 拿掉到期日。',
    inputSchema: {
      type: 'object',
      properties: { boardId: id, cardId: id, todoId: id, dueDate: { type: ['string', 'null'], description: 'YYYY-MM-DD 或 null' } },
      required: ['boardId', 'cardId', 'todoId', 'dueDate'],
    },
  },
  {
    name: 'set_todo_paused',
    description: '暫緩（⏸）或恢復一個待辦項目。暫緩＝先收起來、之後還要做：不出現在任務中心、行事曆、逾期提醒，只在週回顧「將來／也許」。已勾的項目不能暫緩。恢復時截止日若已過會清成無截止日。',
    inputSchema: {
      type: 'object',
      properties: { boardId: id, cardId: id, todoId: id, paused: { type: 'boolean' } },
      required: ['boardId', 'cardId', 'todoId', 'paused'],
    },
  },
  {
    name: 'read_card',
    description: '讀單張卡的全文（保留換行，不截斷；read_board／search_cards 的內容都會截斷）。另附標籤、狀態、建立／修改時間；待辦卡附各項目，連結卡附網址，表格卡附各列。',
    inputSchema: { type: 'object', properties: { boardId: id, cardId: id }, required: ['boardId', 'cardId'] },
  },
  {
    name: 'write_journal',
    description: '寫入或補寫某一天的日記（日誌白板上 journalDate 為該日的卡）。text 是純文字，換行會分段。那天沒有日記就新建；已經有的話必須指定 mode：replace＝整篇換掉、append＝接在後面，沒給會回錯誤（避免蓋掉使用者寫的）。不確定時先用 read_card 讀。',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD' },
        text: { type: 'string', description: '日記內容，最多 5000 字' },
        mode: { type: 'string', enum: ['replace', 'append'] },
      },
      required: ['date', 'text'],
    },
  },
  {
    name: 'trash_card',
    description: '把一張卡移到垃圾桶（使用者可從垃圾桶還原；不提供永久刪除）。boardId／cardId 從 read_board 或 search_cards 取得。',
    inputSchema: { type: 'object', properties: { boardId: id, cardId: id }, required: ['boardId', 'cardId'] },
  },
  {
    name: 'add_todo_card',
    description: '在白板建一張真正的待辦卡（能打勾、有到期日、會出現在任務中心與行事曆）。boardId 不給就放收件匣；不能寫進日誌白板和主頁。卡片放在既有內容旁的空位。回傳 boardId、cardId 與每一項的 todoId，可接著用 set_todo_checked／set_todo_due。',
    inputSchema: {
      type: 'object',
      properties: {
        boardId: { type: 'string', description: '選填，不給＝收件匣' },
        title: { type: 'string', description: '選填，卡片標題，最多 200 字' },
        items: {
          type: 'array',
          minItems: 1,
          maxItems: 50,
          description: '1–50 項',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string', description: '項目文字，最多 500 字' },
              dueDate: { type: ['string', 'null'], description: 'YYYY-MM-DD 或 null' },
            },
            required: ['text'],
          },
        },
      },
      required: ['items'],
    },
  },
  {
    name: 'add_todo_item',
    description: '在既有待辦卡的最後面追加一項（只能用在待辦卡；不會改動或刪除原有項目）。回傳新項目的 todoId。',
    inputSchema: {
      type: 'object',
      properties: {
        boardId: id,
        cardId: id,
        text: { type: 'string', description: '項目文字，最多 500 字' },
        dueDate: { type: ['string', 'null'], description: 'YYYY-MM-DD 或 null' },
      },
      required: ['boardId', 'cardId', 'text'],
    },
  },
  {
    name: 'update_card',
    description: '改既有卡片的文字。只能用在文字卡、便利貼、標題卡、待辦卡（改的是待辦卡的標題，項目請用 set_todo_*／add_todo_item）；日記卡請用 write_journal，其他型別會回錯誤。text 是純文字：文字卡的換行會分段，但原有的粗體、清單等格式會變成一般段落（[[連結]] 是純文字，照寫就會保留）——要保留就用 mode: "append" 接在後面，或先用 read_card 讀過再決定。標題卡與待辦卡標題是單行（換行會變空白，最多 200 字）。mode：replace＝整段換掉（預設）、append＝接在後面。開著的白板會即時更新，使用者可按 Ctrl+Z 復原。',
    inputSchema: {
      type: 'object',
      properties: {
        boardId: id,
        cardId: id,
        text: { type: 'string', description: '新的內容（純文字），最多 5000 字' },
        mode: { type: 'string', enum: ['replace', 'append'], description: '預設 replace' },
      },
      required: ['boardId', 'cardId', 'text'],
    },
  },
  {
    name: 'move_card',
    description: '把一張卡從一塊白板搬到另一塊（例如整理收件匣）。卡片 id 不變，會放進目標白板的「暫存區」（畫布左側面板），使用者打開那塊板再拖上畫布——同手動「移到白板」；搬回收件匣則直接放上畫布（收件匣沒有暫存區）。目標不能是資料夾、垃圾桶裡的板、主頁、日誌白板或已封存的板；日記卡不能搬。搬完那兩塊板若正開著，它們的 Ctrl+Z 紀錄會清掉（避免復原後變成兩份）；要反悔就再呼叫一次搬回來。',
    inputSchema: {
      type: 'object',
      properties: { cardId: id, fromBoardId: id, toBoardId: id },
      required: ['cardId', 'fromBoardId', 'toBoardId'],
    },
  },
  {
    name: 'create_board',
    description: '建一塊新的空白板（不會切換使用者正在看的白板）。名稱跟既有白板重複時會自動加編號，回傳實際名稱與 boardId，可接著用 add_todo_card／move_card 放卡。folder 可給資料夾名稱或 id；找不到不會自動建資料夾，會回錯誤並列出現有資料夾。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '白板名稱，最多 100 字' },
        folder: { type: 'string', description: '選填，資料夾名稱或 id；不給＝不放資料夾' },
      },
      required: ['name'],
    },
  },
  {
    name: 'restore_card',
    description: '把垃圾桶裡的一張卡放回它原本的白板（trash_card 的反悔）。cardId 就是丟進垃圾桶前的 cardId；同一張卡丟過不只一次時還原最新那次，給 boardId 可限定從哪塊板丟的。原白板也在垃圾桶的話會回錯誤（請使用者先還原白板）。白板正開著時卡會立刻出現。',
    inputSchema: {
      type: 'object',
      properties: { cardId: id, boardId: { type: 'string', description: '選填，原本所在的白板 id' } },
      required: ['cardId'],
    },
  },
];

function readEndpoint() {
  try {
    const ep = JSON.parse(fs.readFileSync(ENDPOINT_FILE, 'utf8'));
    return ep && ep.version === 1 && ep.port && ep.token ? ep : null;
  } catch {
    return null;
  }
}

/** 呼叫 App；回傳 MCP 的 tools/call 結果 */
async function callScout(name, args) {
  const ep = readEndpoint();
  if (!ep) return toolError(NOT_RUNNING);
  let res;
  try {
    res = await fetch(`http://127.0.0.1:${ep.port}/call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ep.token}` },
      body: JSON.stringify({ tool: name, args: args ?? {} }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    // 連線被拒＝App 當掉沒刪到 endpoint 檔，當作沒開
    return toolError(NOT_RUNNING);
  }
  const result = await res.json().catch(() => null);
  if (!result) return toolError(`Scout 回應格式不對（HTTP ${res.status}）`);
  if (!result.ok) return toolError(result.error ?? `失敗（HTTP ${res.status}）`);
  // view_board：圖片用 MCP 的 image 內容回，其餘資訊照舊是文字
  if (name === 'view_board' && result.data?.image) {
    const { image, ...info } = result.data;
    return { content: [{ type: 'image', data: image, mimeType: 'image/png' }, { type: 'text', text: JSON.stringify(info, null, 2) }] };
  }
  return { content: [{ type: 'text', text: JSON.stringify(result.data, null, 2) }] };
}

const toolError = (text) => ({ content: [{ type: 'text', text }], isError: true });

async function handle(msg) {
  switch (msg.method) {
    case 'initialize':
      return {
        protocolVersion: typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : FALLBACK_PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      };
    case 'ping':
      return {};
    case 'tools/list':
      return { tools: TOOLS };
    case 'tools/call': {
      const name = msg.params?.name;
      if (!TOOLS.some(t => t.name === name)) throw Object.assign(new Error(`沒有這個工具：${name}`), { code: -32602 });
      return callScout(name, msg.params?.arguments);
    }
    default:
      throw Object.assign(new Error(`不支援的方法：${msg.method}`), { code: -32601 });
  }
}

const write = (obj) => process.stdout.write(JSON.stringify(obj) + '\n');

readline.createInterface({ input: process.stdin }).on('line', async (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch {
    write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    return;
  }
  // 通知（沒有 id，例如 notifications/initialized）不必回
  if (msg.id === undefined || msg.id === null) return;
  try {
    write({ jsonrpc: '2.0', id: msg.id, result: await handle(msg) });
  } catch (err) {
    write({ jsonrpc: '2.0', id: msg.id, error: { code: err.code ?? -32603, message: err.message } });
  }
});
