// src/utils/snapshotPatch.ts
//
// 「改一張卡的某個欄位」的純函式（S3 手機編輯）。
//
// ── 為什麼要獨立一層 ────────────────────────────────────────────────────────
// 桌機改卡片走的是 tldraw 的 `editor.updateShape`——那需要一個活著的編輯器。
// 手機沒有 tldraw，只能直接改 snapshot JSON。這裡就是那條路：
// 輸入一份 snapshot、輸出一份新的 snapshot，**不改原本的**。
//
// ⚠️ 一律回新物件（不 mutate 傳進來的 snapshot）。理由不是潔癖：
// 手機端的合併需要拿「改之前」與「改之後」兩份去比對，就地改掉的話
// base 會跟著變，合併就永遠算不出「本機動過什麼」。
import { getSnapshotStore, withUpdatedStore } from './snapshot'
import type { TLEditorSnapshot } from 'tldraw'
import { stampUpdated, withCheckedAt } from './cardActivity'
import type { TodoItem } from '../components/card-shape/type/CardShape'
import { pauseTodoItem, resumeTodoItem, clearPauseOnCheck } from './todoPause'

/**
 * 只改一張 shape 的 props，其餘原封不動；找不到那張卡就回原 snapshot。
 * 有改到就順手蓋 meta.updatedAt（RC16：週回顧靠它判斷這張卡哪一週動過）。
 */
function patchCardProps(
    snapshot: TLEditorSnapshot,
    shapeId: string,
    patch: (props: Record<string, unknown>) => Record<string, unknown> | null,
): TLEditorSnapshot {
    const store = getSnapshotStore(snapshot)
    const rec = store[shapeId]
    if (!rec || rec.typeName !== 'shape') return snapshot

    const nextProps = patch((rec.props ?? {}) as Record<string, unknown>)
    if (nextProps === null) return snapshot

    return withUpdatedStore(snapshot, {
        ...store,
        [shapeId]: { ...rec, props: nextProps, meta: stampUpdated(rec.meta, Date.now()) },
    })
}

/**
 * 勾／取消勾一個待辦項目。
 *
 * ⚠️ 用 **todo 的 id** 定位，不是陣列索引。索引會隨著另一端新增/刪除項目而位移，
 * 拿索引去勾等於「勾到當時排在第 3 個的那一項」，兩端一起動時會勾錯人。
 */
export function toggleTodo(
    snapshot: TLEditorSnapshot,
    shapeId: string,
    todoId: string,
    checked: boolean,
): TLEditorSnapshot {
    return patchCardProps(snapshot, shapeId, props => {
        const todos = props.todos
        if (!Array.isArray(todos)) return null
        let hit = false
        const next = (todos as { id?: string }[]).map(t => {
            if (t?.id !== todoId) return t
            hit = true
            // 勾掉時一併清掉暫緩（週回顧「✓ 不做了」也走這裡）
            return checked ? clearPauseOnCheck({ ...t, checked } as TodoItem) : { ...t, checked }
        })
        if (!hit) return null
        return { ...props, todos: withCheckedAt(todos as TodoItem[], next as TodoItem[], Date.now()) }
    })
}

/**
 * 改一個待辦項目的到期日（'YYYY-MM-DD'；null＝拿掉到期日）。
 * 同 toggleTodo 用 todo 的 id 定位；找不到就回傳原 snapshot。
 */
export function setTodoDue(
    snapshot: TLEditorSnapshot,
    shapeId: string,
    todoId: string,
    dueDate: string | null,
): TLEditorSnapshot {
    return patchCardProps(snapshot, shapeId, props => {
        const todos = props.todos
        if (!Array.isArray(todos)) return null
        let hit = false
        const next = (todos as { id?: string }[]).map(t => {
            if (t?.id !== todoId) return t
            hit = true
            return { ...t, dueDate }
        })
        return hit ? { ...props, todos: next } : null
    })
}

/**
 * 待辦的番茄數 +1（番茄鐘綁這項、專注跑完時）。
 * 同 toggleTodo 用 todo 的 id 定位；找不到就回傳原 snapshot。
 */
export function addTodoFocus(
    snapshot: TLEditorSnapshot,
    shapeId: string,
    todoId: string,
): TLEditorSnapshot {
    return patchCardProps(snapshot, shapeId, props => {
        const todos = props.todos
        if (!Array.isArray(todos)) return null
        let hit = false
        const next = (todos as { id?: string; focusCount?: unknown }[]).map(t => {
            if (t?.id !== todoId) return t
            hit = true
            const prev = typeof t.focusCount === 'number' && t.focusCount >= 0 ? t.focusCount : 0
            return { ...t, focusCount: prev + 1 }
        })
        return hit ? { ...props, todos: next } : null
    })
}

/**
 * 把待辦排進某個時段（null＝取消排程）。時段格式見 TodoItem.scheduledStart。
 * 同 toggleTodo 用 todo 的 id 定位；找不到就回傳原 snapshot。
 */
export function setTodoSchedule(
    snapshot: TLEditorSnapshot,
    shapeId: string,
    todoId: string,
    slot: { start: string; end: string } | null,
): TLEditorSnapshot {
    return patchCardProps(snapshot, shapeId, props => {
        const todos = props.todos
        if (!Array.isArray(todos)) return null
        let hit = false
        const next = (todos as { id?: string }[]).map(t => {
            if (t?.id !== todoId) return t
            hit = true
            if (slot) return { ...t, scheduledStart: slot.start, scheduledEnd: slot.end }
            const rest = { ...t } as Record<string, unknown>
            delete rest.scheduledStart
            delete rest.scheduledEnd
            return rest
        })
        return hit ? { ...props, todos: next } : null
    })
}

/**
 * 暫緩／恢復一個待辦項目（規則見 todoPause.ts）。恢復時截止日已過會清成 null。
 * 已勾的項目不能暫緩；狀態沒變就回傳原 snapshot。
 */
export function setTodoPaused(
    snapshot: TLEditorSnapshot,
    shapeId: string,
    todoId: string,
    paused: boolean,
    todayStr: string,
    now: Date = new Date(),
): TLEditorSnapshot {
    return patchCardProps(snapshot, shapeId, props => {
        const todos = props.todos
        if (!Array.isArray(todos)) return null
        let changed = false
        const next = (todos as TodoItem[]).map(t => {
            if (t?.id !== todoId) return t
            const n = paused ? pauseTodoItem(t, now) : resumeTodoItem(t, todayStr)
            if (n !== t) changed = true
            return n
        })
        return changed ? { ...props, todos: next } : null
    })
}

/** 待辦項目 id：6 碼隨機，同一張卡內保證不重複 */
export function newTodoId(taken: Iterable<string> = []): string {
    const used = new Set(taken)
    let id: string
    do { id = Math.random().toString(36).slice(2, 8) } while (id.length < 6 || used.has(id))
    return id
}

/**
 * 在待辦卡最後面追加一項（MCP 的 add_todo_item）。只新增，不碰既有項目。
 * 卡片不存在或不是待辦卡回 null。
 */
export function appendTodoItem(
    snapshot: TLEditorSnapshot,
    shapeId: string,
    text: string,
    dueDate: string | null,
): { snapshot: TLEditorSnapshot; todoId: string } | null {
    let todoId = ''
    const next = patchCardProps(snapshot, shapeId, props => {
        if (props.type !== 'todo') return null
        const todos = Array.isArray(props.todos) ? props.todos as { id?: string }[] : []
        todoId = newTodoId(todos.map(t => String(t?.id ?? '')))
        return { ...props, todos: [...todos, { id: todoId, text, checked: false, dueDate }] }
    })
    return next === snapshot ? null : { snapshot: next, todoId }
}

/** 這兩種卡的 `props.text` 是純文字，桌機照原樣顯示；其他文字類的卡是 HTML */
export function isPlainTextCard(type: unknown): boolean {
    return type === 'sticky' || type === 'heading'
}

/**
 * 換掉卡片的內容（文字卡、日記、便利貼、標題卡）。
 *
 * ⚠️ 傳進來的是**純文字**（手機上編輯的就是純文字），這裡包成 `<p>` 段落再存。
 * 直接把純文字塞進 `props.text` 的話，桌機那邊用 TipTap 讀它會把整段當成一行、
 * 換行全部消失——因為那個欄位的約定一直是 HTML。
 * 便利貼與標題卡相反：包了 `<p>` 桌機就會把 `<p>` 顯示出來（2026-12-31 查到）。標題卡是單行。
 */
export function setCardText(
    snapshot: TLEditorSnapshot,
    shapeId: string,
    plainText: string,
): TLEditorSnapshot {
    return patchCardProps(snapshot, shapeId, props => ({
        ...props,
        text: props.type === 'heading' ? plainText.replace(/\s*\n\s*/g, ' ').trim()
            : isPlainTextCard(props.type) ? plainText
            : plainTextToHtml(plainText),
    }))
}

/**
 * 把 `props.text` 原樣換掉（不轉 HTML）：呼叫端已備好最終要存的值（MCP 的 update_card）。
 * 文字卡的 props.text 約定是 HTML——手上是純文字的話要用 setCardText。
 */
export function setCardRawText(
    snapshot: TLEditorSnapshot,
    shapeId: string,
    text: string,
): TLEditorSnapshot {
    return patchCardProps(snapshot, shapeId, props => ({ ...props, text }))
}

/** 純文字 → TipTap 認得的最小 HTML（每一行一個 `<p>`，空行保留成空段落）*/
export function plainTextToHtml(text: string): string {
    if (!text.trim()) return ''
    return text
        .split('\n')
        .map(line => `<p>${escapeHtml(line)}</p>`)
        .join('')
}

function escapeHtml(s: string): string {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
}

/** 改卡片狀態（none / todo / in-progress / done）*/
export function setCardStatus(
    snapshot: TLEditorSnapshot,
    shapeId: string,
    cardStatus: string,
): TLEditorSnapshot {
    return patchCardProps(snapshot, shapeId, props => ({ ...props, cardStatus }))
}

/** 改優先級（none / low / medium / high）*/
export function setCardPriority(
    snapshot: TLEditorSnapshot,
    shapeId: string,
    priority: string,
): TLEditorSnapshot {
    return patchCardProps(snapshot, shapeId, props => ({ ...props, priority }))
}
