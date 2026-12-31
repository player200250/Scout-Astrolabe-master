// linkMeta.js — 從網頁 HTML 取出連結卡要用的標題、說明、縮圖
//
// 純函式、不 import electron，才能直接在 vitest 裡測（同 externalUrl.js）。

const NAMED = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–',
    lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', middot: '·', bull: '•', laquo: '«', raquo: '»',
    copy: '©', reg: '®', trade: '™',
};

/** @param {string} s */
export function decodeEntities(s) {
    return s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]+));/gi, (all, hex, dec, name) => {
        if (name) return NAMED[name.toLowerCase()] ?? all;
        const code = hex ? parseInt(hex, 16) : parseInt(dec, 10);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
    });
}

/** 換行與連續空白收成一格 */
const clean = (s) => decodeEntities(s ?? '').replace(/\s+/g, ' ').trim();

/**
 * 依「HTTP 標頭 → 網頁自己寫的 charset → UTF-8」決定編碼（舊中文網站常是 Big5／GBK）。
 * @param {ArrayBuffer | Uint8Array} buffer
 * @param {string | null} [contentType]
 */
export function decodeHtml(buffer, contentType) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const fromHeader = /charset=["']?([\w-]+)/i.exec(contentType ?? '')?.[1];
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
    const fromMeta = /<meta[^>]+charset=["']?\s*([\w-]+)/i.exec(head)?.[1];
    for (const label of [fromHeader, fromMeta]) {
        if (!label) continue;
        try { return new TextDecoder(label).decode(bytes); } catch { /* 不認得的編碼名稱，試下一個 */ }
    }
    return new TextDecoder('utf-8').decode(bytes);
}

/**
 * @param {string} html
 * @param {string} pageUrl 實際載入的網址，用來補完相對路徑的縮圖
 * @returns {{ title: string, description: string, image: string | null }}
 */
export function parseLinkMeta(html, pageUrl) {
    const src = html.slice(0, 2_000_000);
    /** @type {Map<string, string>} */
    const meta = new Map();
    for (const [tag] of src.matchAll(/<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
        /** @type {Record<string, string>} */
        const attrs = {};
        for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
            attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
        }
        const key = (attrs.property || attrs.name || '').toLowerCase();
        const value = clean(attrs.content);
        if (key && value && !meta.has(key)) meta.set(key, value);
    }
    const pick = (...keys) => keys.map(k => meta.get(k)).find(Boolean);
    const titleTag = clean(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(src)?.[1]);

    let image = null;
    const rawImage = pick('og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image', 'twitter:image:src');
    if (rawImage) {
        try {
            const u = new URL(rawImage, pageUrl);
            if (u.protocol === 'http:' || u.protocol === 'https:') image = u.href;
        } catch { /* 網址壞掉就當作沒有縮圖 */ }
    }
    return {
        title: pick('og:title', 'twitter:title') || titleTag || pageUrl,
        description: pick('og:description', 'description', 'twitter:description') || '',
        image,
    };
}
