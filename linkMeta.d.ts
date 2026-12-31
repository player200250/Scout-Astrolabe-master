export function decodeEntities(s: string): string
export function decodeHtml(buffer: ArrayBuffer | Uint8Array, contentType?: string | null): string
export function parseLinkMeta(html: string, pageUrl: string): { title: string; description: string; image: string | null }
