// src/mobile/appUpdate.ts — 手機 App 切回前台時看看有沒有新版
//
// 加到主畫面的 App 切回來不會重新載入，可能好幾天都停在舊版（警告、修正都看不到）。
// 做法：抓最新的 index.html，比對主程式檔名（檔名帶 hash，改版就會變）。

/** index.html 裡主程式的檔名；找不到回 null */
export function mainScriptOf(html: string): string | null {
    return html.match(/<script[^>]*\bsrc="[^"]*?(assets\/index-[^"]+\.js)"/)?.[1] ?? null
}

/** 正在打字，或有打了還沒送出的字：不能重新載入，會不見 */
export function hasUnsavedInput(doc: Document): boolean {
    const fields = [...doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea, input')]
    return fields.some(f => f === doc.activeElement || f.value.trim() !== '')
}

export async function reloadIfOutdated(): Promise<void> {
    try {
        const current = mainScriptOf(document.documentElement.outerHTML)
        const res = await fetch('./index.html', { cache: 'no-store' })
        if (!res.ok) return
        const latest = mainScriptOf(await res.text())
        if (!current || !latest || current === latest || hasUnsavedInput(document)) return
        location.reload()
    } catch { /* 沒網路：下次切回來再看 */ }
}
