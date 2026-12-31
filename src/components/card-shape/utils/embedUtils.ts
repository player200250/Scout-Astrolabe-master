import { getLinkPreview } from '../../../platform/linkPreview'

export interface EmbedData {
    embedUrl: string | null
    isEmbeddable: boolean
    domain: string
}

/** 補上 https://；已經有 http(s) 或其他協定（mailto: 等）的照原樣 */
export function normalizeUrl(raw: string): string {
    const url = raw.trim()
    if (!url || /^[a-z][a-z\d+.-]*:\/\//i.test(url) || /^(mailto|tel):/i.test(url)) return url
    return `https://${url}`
}

/** 沒打 https:// 時，這些結尾比較像檔名而不是網站 */
const FILE_EXT = /\.(md|txt|js|ts|jsx|tsx|json|css|html?|py|cs|cpp|java|rs|sh|pdf|docx?|xlsx?|pptx?|csv|zip|rar|7z|exe|png|jpe?g|gif|svg|webp|psd|mp3|mp4|mov|wav)$/i

/** 貼上的純文字是不是一個網址。「hello」「你好」「3.14」「main.ts」都不是 */
export function looksLikeUrl(raw: string): boolean {
    const text = raw.trim()
    if (!text || /\s/.test(text)) return false
    const hasScheme = /^https?:\/\//i.test(text)
    let host: string
    try { host = new URL(hasScheme ? text : `https://${text}`).hostname } catch { return false }
    if (hasScheme) return true
    if (/^[^/?#]*@/.test(text)) return false // 電子郵件
    if (/^[^/?#]*[。．｡]/.test(text)) return false // 全形句號：URL 會把它當成點，但那是一句話
    if (!/\.([a-z]{2,}|xn--[a-z\d-]+)$/i.test(host)) return false
    return /[/?#]/.test(text) || /^www\./i.test(text) || !FILE_EXT.test(text)
}

export function getEmbedData(url: string): EmbedData {
    const trimmedUrl = url.trim()
    let domain = trimmedUrl
    let embedUrl: string | null = null
    let isEmbeddable = false

    try {
        const fullUrl = trimmedUrl.startsWith('http') ? trimmedUrl : `https://${trimmedUrl}`
        const urlObj = new URL(fullUrl)
        domain = urlObj.hostname.replace(/^www\./, '')

        if (domain.includes('youtube.com') || domain.includes('youtu.be')) {
            let videoId = ''
            if (urlObj.hostname.includes('youtube.com')) {
                const byPath = urlObj.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)
                if (byPath) {
                    videoId = byPath[1]
                } else {
                    videoId = new URLSearchParams(urlObj.search).get('v') || ''
                }
            } else if (urlObj.hostname.includes('youtu.be')) {
                videoId = urlObj.pathname.substring(1)
            }
            if (videoId) {
                embedUrl = `https://www.youtube.com/embed/${videoId}?autoplay=0&modestbranding=1&rel=0`
                isEmbeddable = true
                domain = 'YouTube'
            }
        } else if (domain.includes('bilibili.com')) {
            const bvMatch = urlObj.pathname.match(/\/video\/(BV[a-zA-Z0-9]+)/)
            const avMatch = urlObj.pathname.match(/\/video\/av(\d+)/)
            if (bvMatch) {
                embedUrl = `https://player.bilibili.com/player.html?bvid=${bvMatch[1]}&autoplay=0`
                isEmbeddable = true
                domain = 'Bilibili'
            } else if (avMatch) {
                embedUrl = `https://player.bilibili.com/player.html?aid=${avMatch[1]}&autoplay=0`
                isEmbeddable = true
                domain = 'Bilibili'
            }
        } else if (domain.includes('vimeo.com')) {
            const match = urlObj.pathname.match(/\/(\d+)$/)
            if (match && match[1]) {
                embedUrl = `https://player.vimeo.com/video/${match[1]}`
                isEmbeddable = true
                domain = 'Vimeo'
            }
        }
    } catch {
        domain = trimmedUrl
    }

    return { embedUrl, isEmbeddable, domain }
}

export interface LinkMeta {
    title?: string
    description?: string
    thumbnail?: string
    /** 網頁讀不到；title 是「無法讀取網頁」 */
    failed?: boolean
}

/**
 * Fetch link metadata for a URL.
 * - YouTube / Vimeo: uses their public oEmbed API (CORS-safe, no server needed).
 * - Other URLs: falls back to the platform linkPreview seam (Electron scraper; null on web).
 */
export async function fetchLinkMeta(url: string, embed: EmbedData): Promise<LinkMeta> {
    if (embed.isEmbeddable) {
        try {
            let oembedEndpoint = ''
            if (embed.domain === 'YouTube') {
                oembedEndpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`
            } else if (embed.domain === 'Vimeo') {
                oembedEndpoint = `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url)}`
            }
            if (oembedEndpoint) {
                const res = await fetch(oembedEndpoint)
                if (res.ok) {
                    const data = await res.json() as { title?: string; thumbnail_url?: string }
                    // 部分直播會回 200 但沒有標題，改走下面的網頁解析
                    if (data.title) return { title: data.title, thumbnail: data.thumbnail_url }
                }
            }
        } catch { /* network failure — fall through */ }
    }

    // Fallback: Electron main-process scraper（無 electronAPI／非瀏覽器／失敗時回 null）
    const meta = await getLinkPreview(url)
    if (meta) {
        return {
            title: meta.title,
            description: meta.description ?? undefined,
            thumbnail: meta.image ?? undefined,
            ...(meta.failed && { failed: true }),
        }
    }

    return {}
}
