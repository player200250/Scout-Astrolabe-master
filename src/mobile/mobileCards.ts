// src/mobile/mobileCards.ts
//
// 把 tldraw snapshot 裡的卡片轉成手機看得懂的顯示模型（S2 唯讀瀏覽）。
//
// ── 為什麼手機不必跑 tldraw ─────────────────────────────────────────────────
// 卡片是 snapshot store 裡的 `card` shape，而讀它只需要純 JSON 操作——
// `getCardShapes` 是純函式，不碰 canvas、不碰編輯器。這是當初 S0(a) 把
// 「卡片擷取」抽成純函式時就鋪好的路，也是手機端能不打包 tldraw（419 kB → 不含）
// 的原因。
//
// ── 這一層只負責「怎麼顯示」，不負責「怎麼改」 ─────────────────────────────
// 全部是純函式，S3（手機編輯）要動的是反方向的 patch，不要把寫入邏輯混進來。
//
// ⚠️ 唯一的環境相依：`stripHtml` 內部用 DOMParser，所以這個模組**只能在頁面用，
// 不能進 service worker**（SW 沒有 DOMParser）。速記的送出路徑刻意不碰這裡，
// 就是為了讓 sw.ts 維持自足。測試檔因此要標 `@vitest-environment jsdom`。
import { getCardShapes } from '../utils/snapshot'
import { isPlainTextCard } from '../utils/snapshotPatch'
import { stripHtml } from '../utils/stringUtils'
import type { TLEditorSnapshot } from 'tldraw'

export type MobileCardType =
    | 'text' | 'todo' | 'link' | 'journal' | 'heading'
    | 'sticky' | 'table' | 'color' | 'file' | 'image' | 'board' | 'unknown'

export interface MobileTodo {
    /**
     * ⚠️ 勾選一定要用 id 定位，不是陣列索引。索引會隨著另一端新增/刪除項目而位移，
     * 拿索引去勾等於「勾到當時排在第 N 個的那一項」——兩端一起動時會勾錯人。
     */
    id: string
    text: string
    checked: boolean
    dueDate: string | null
}

export interface MobileCard {
    id: string
    type: MobileCardType
    /** 列表上那一行粗體字；沒有可辨識的標題時為空字串 */
    title: string
    /**
     * 標題底下的內容，**去掉 HTML 的全文，不是預覽**。
     *
     * ⚠️ 這裡絕對不可以截斷：S3 的編輯草稿就是用 `title + '\n' + body` 組出來的，
     * 截斷過的字串存回去 ＝ 使用者按一次「編輯 → 儲存」就永久刪掉後面的內容。
     * 要顯示多長是 UI 的事（`.card-body` 用 CSS line-clamp 收），不要退回這一層做。
     */
    body: string
    /** 編輯框的原文：跟 title＋body 一樣是全文，但保留空行、照原本順序 */
    editText: string
    /**
     * 內文帶有純文字表達不了的格式（標題、粗體、清單、連結…）。
     * 手機編輯存回去只剩 `<p>`，這些格式會消失 ⇒ UI 要在編輯前先講。
     */
    hasFormatting: boolean
    todos: MobileTodo[]
    /** link 卡的網址；其餘型別為 null */
    url: string | null
    /** file／image 卡的原始檔名——**手機打不開它們**，只能顯示名字 */
    fileName: string | null
    tags: string[]
    /** 排序用：卡片在畫布上的位置（由上而下、由左而右） */
    x: number
    y: number
}

const KNOWN_TYPES = new Set<MobileCardType>([
    'text', 'todo', 'link', 'journal', 'heading',
    'sticky', 'table', 'color', 'file', 'image', 'board',
])

/**
 * 把卡片 HTML 切成「一行一行的純文字」。
 *
 * ⚠️ **不能直接 `stripHtml` 再切**：它把區塊元素之間壓成一個空格，`<p>a</p><p>b</p>`
 * 剝完是「a b」一整行，那時候再怎麼切都分不出行。所以先把區塊結尾與 `<br>` 換成
 * 真的換行，再逐行剝。純文字卡（速記）本來就用 `\n`，一起走同一條路。
 */
function htmlToLines(html: string): string[] {
    return html
        .replace(/<\/(p|div|li|h[1-6]|blockquote|pre|tr)>|<br\s*\/?>/gi, '$&\n')
        .split('\n')
        .map(l => stripHtml(l).trim())
        .filter(Boolean)
}

/** 空段落的記號（正文不會出現的字元） */
const BLANK = '\uE000'

/**
 * 卡片 HTML → 編輯框裡的純文字，**空行要留著**：顯示時省略空行沒差，
 * 但編輯框的字會整個存回去，少了空行就真的不見了。
 */
export function toEditText(html: string): string {
    // 沒有標籤的舊資料本來就用 \n 分行
    if (!/<[a-z/]/i.test(html)) return html.split('\n').map(l => stripHtml(l)).join('\n')
    const marked = html
        .replace(/<p\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>/gi, `\n${BLANK}\n`)
        .replace(/<br\s*\/?>(?=\s*<br)/gi, `<br>\n${BLANK}\n`)
    return htmlToLines(marked).map(l => (l === BLANK ? '' : l)).join('\n')
}

/**
 * 從卡片內容取出標題與內文。
 *
 * 有 H1/H2 就拿它當標題（與桌機 `splitTitleBody` 同一套規則）；沒有標題標籤的卡
 * ——速記卡、以及在手機上編輯過的卡——才退成「第一行當標題」。
 *
 * ⚠️⚠️ **這裡的 body 是「可以存回去的全文」，不是預覽字串**，兩件事因此不能省：
 *
 * ① **不截斷**。桌機 `splitTitleBody` 預設截到 200 字，那是給卡片庫**預覽格子**用的；
 *    手機的 body 卻會被 `MobileBrowse` 當成編輯草稿的原文 ⇒ 沿用預設值等於
 *    「在手機上編輯一次，200 字以後的內容就永久消失」。2026-08-04 真的吃掉了
 *    8/3 的日記（存回去只剩 207 字，斷在句子中間）。
 * ② **保留行**。存檔走 `plainTextToHtml`（一行一個 `<p>`、**沒有 `\n`**），所以若這裡
 *    把行壓成空格，下一次讀回來就只剩一行 ⇒ 整篇變成標題、body 空的，再編一次
 *    段落就全黏死。往返要穩定，切行與組行必須是同一套規則。
 *
 * 剩下的已知損耗（**還沒解**）：粗體、清單、`<h2>` 以外的結構在手機編輯後回不來，
 * 因為手機編的就是純文字。第一次編輯 h2 卡時標題會降級成普通段落。
 */
export function splitCardText(html: string): { title: string; body: string } {
    const hMatch = html.match(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/i)
    if (hMatch) {
        const title = stripHtml(hMatch[1])
        if (title) {
            const rest = html.replace(/<h[12][^>]*>[\s\S]*?<\/h[12]>/i, ' ')
            return { title, body: htmlToLines(rest).join('\n') }
        }
    }

    const lines = htmlToLines(html)
    if (lines.length === 0) return { title: '', body: '' }
    return { title: lines[0], body: lines.slice(1).join('\n') }
}

/** 把一張 snapshot card shape 轉成顯示模型 */
export function toMobileCard(shape: {
    id: string
    x: number
    y: number
    props: Record<string, unknown>
}): MobileCard {
    const p = shape.props
    const rawType = typeof p.type === 'string' ? p.type : 'unknown'
    const type: MobileCardType = KNOWN_TYPES.has(rawType as MobileCardType)
        ? rawType as MobileCardType
        : 'unknown'

    const html = typeof p.text === 'string' ? p.text : ''
    // 便利貼、標題卡是純文字：不能當 HTML 拆，不然內文的「<」會被當成標籤吃掉
    const plain = isPlainTextCard(type)
    const lines = html.split('\n').map(l => l.trim()).filter(Boolean)
    const { title, body } = plain
        ? { title: lines[0] ?? '', body: lines.slice(1).join('\n') }
        : splitCardText(html)

    const todos: MobileTodo[] = Array.isArray(p.todos)
        ? (p.todos as { id?: string; text?: string; checked?: boolean; dueDate?: string | null }[])
            .map(t => ({
                id: typeof t.id === 'string' ? t.id : '',
                text: stripHtml(t.text ?? ''),
                checked: !!t.checked,
                dueDate: t.dueDate ?? null,
            }))
            // 沒有 id 的項目（很舊的資料）不給勾——沒有 id 就無法安全定位
            .filter(t => t.text.length > 0 && t.id.length > 0)
        : []

    // 各型別的「標題」來源不一樣，硬套第一行會讓連結卡與檔案卡整列空白
    let finalTitle = title
    if (type === 'link' && !finalTitle) finalTitle = typeof p.title === 'string' ? p.title : (typeof p.url === 'string' ? p.url : '')
    if ((type === 'file' || type === 'image') && !finalTitle) {
        finalTitle = typeof p.originalName === 'string' ? p.originalName : ''
    }

    return {
        id: shape.id,
        type,
        title: finalTitle,
        body,
        editText: plain ? html : toEditText(html),
        hasFormatting: !plain && hasRichFormatting(html),
        todos,
        url: typeof p.url === 'string' ? p.url : null,
        fileName: typeof p.originalName === 'string' ? p.originalName : null,
        tags: Array.isArray(p.tags) ? (p.tags as unknown[]).filter((t): t is string => typeof t === 'string') : [],
        x: shape.x,
        y: shape.y,
    }
}

/**
 * 存回去會不會掉格式：只有不帶屬性的 `<p>`／`<br>` 能被 `plainTextToHtml` 原樣重建，
 * 其他任何標籤（或帶 class/style 的 `<p>`）都會在手機編輯後消失。
 */
export function hasRichFormatting(html: string): boolean {
    return /<(?!\/?p>|br\s*\/?>)/i.test(html)
}

/**
 * 一塊板的所有卡片，**照畫布位置排序**（先上下、再左右）。
 *
 * snapshot store 是物件，鍵順序不保證與視覺順序一致——不排的話，手機上的
 * 卡片順序會跟桌機看到的排版完全對不起來，同一塊板在兩邊像兩塊板。
 * 容差 40px：同一「列」的卡片高度常有些微差異，不容差的話會被拆成好幾列。
 */
export function readBoardCards(snapshot: TLEditorSnapshot | null): MobileCard[] {
    return getCardShapes(snapshot)
        .map(s => toMobileCard(s as unknown as { id: string; x: number; y: number; props: Record<string, unknown> }))
        .sort((a, b) => (Math.abs(a.y - b.y) > 40 ? a.y - b.y : a.x - b.x))
}

/** 一塊板的摘要，用在清單那一列（不必展開就知道裡面有什麼） */
export function summarizeCards(cards: MobileCard[]): string {
    if (cards.length === 0) return '空白板'
    const openTodos = cards.reduce((n, c) => n + c.todos.filter(t => !t.checked).length, 0)
    const parts = [`${cards.length} 張卡`]
    if (openTodos > 0) parts.push(`${openTodos} 項未完成`)
    return parts.join(' · ')
}
