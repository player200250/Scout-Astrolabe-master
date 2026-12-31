// src/utils/linkMeta.test.ts — 連結卡的標題、說明、縮圖解析（根目錄 linkMeta.js）
import { describe, it, expect } from 'vitest'
import { decodeEntities, decodeHtml, parseLinkMeta } from '../../linkMeta.js'

const URL_ = 'https://site.test/a/page'

describe('parseLinkMeta', () => {
    it('解開 &amp; 等符號，說明遇到單引號不截斷', () => {
        const r = parseLinkMeta(`<meta property="og:title" content="A &amp; B &#39;C&#39;"><meta property="og:description" content="It's fine">`, URL_)
        expect(r.title).toBe("A & B 'C'")
        expect(r.description).toBe("It's fine")
    })
    it('content 寫在 property 前面也讀得到內容，不是讀成 og:title', () => {
        expect(parseLinkMeta('<meta content="My title page" property="og:title">', URL_).title).toBe('My title page')
    })
    it('標題有換行 → 收成一行', () => {
        expect(parseLinkMeta('<title>\n 多行\n 標題\n</title>', URL_).title).toBe('多行 標題')
    })
    it('og:title 優先於 <title>；空的 og:title 不算', () => {
        expect(parseLinkMeta('<title>T</title><meta property="og:title" content="OG">', URL_).title).toBe('OG')
        expect(parseLinkMeta('<title>T</title><meta property="og:title" content="">', URL_).title).toBe('T')
    })
    it('og:site_name、og:image:alt 不會被當成標題或縮圖', () => {
        const r = parseLinkMeta('<meta property="og:image:alt" content="說明圖"><meta name="apple-mobile-web-app-title" content="App"><title>T</title>', URL_)
        expect(r).toEqual({ title: 'T', description: '', image: null })
    })
    it('相對路徑的縮圖補成完整網址；非 http(s) 不收', () => {
        expect(parseLinkMeta('<meta property="og:image" content="/pic.png">', URL_).image).toBe('https://site.test/pic.png')
        expect(parseLinkMeta('<meta property="og:image" content="file:///C:/a.png">', URL_).image).toBeNull()
    })
    it('什麼都沒有 → 標題用網址', () => {
        expect(parseLinkMeta('<p>hi</p>', URL_)).toEqual({ title: URL_, description: '', image: null })
    })
    it('不認得的符號原樣留著，只解一層', () => {
        expect(decodeEntities('&foo; &amp;lt; &#x4e2d;')).toBe('&foo; &lt; 中')
    })
})

describe('decodeHtml', () => {
    const big5 = [0xa4, 0xa4, 0xa4, 0xe5] // 中文
    const bytes = (s: string) => [...new TextEncoder().encode(s)]
    it('網頁自己寫 charset=big5', () => {
        expect(decodeHtml(new Uint8Array([...bytes('<meta charset="big5"><title>'), ...big5]))).toContain('中文')
    })
    it('標頭寫 big5', () => {
        expect(decodeHtml(new Uint8Array(big5), 'text/html; charset=Big5')).toBe('中文')
    })
    it('沒寫或寫錯 → UTF-8', () => {
        expect(decodeHtml(new Uint8Array(bytes('中文')))).toBe('中文')
        expect(decodeHtml(new Uint8Array(bytes('中文')), 'text/html; charset=nope')).toBe('中文')
    })
})
