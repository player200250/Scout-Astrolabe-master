// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mainScriptOf, hasUnsavedInput } from './appUpdate'

describe('手機 App 更新檢查', () => {
    it('認得主程式檔名（建置後的 index.html）', () => {
        expect(mainScriptOf('<script type="module" crossorigin src="./assets/index-Y6RPwepR.js"></script>')).toBe('assets/index-Y6RPwepR.js')
        // 頁面自己的 DOM 序列化後屬性寫法不同，也要認得
        expect(mainScriptOf('<script type="module" crossorigin="" src="./assets/index-Y6RPwepR.js"></script>')).toBe('assets/index-Y6RPwepR.js')
        expect(mainScriptOf('<p>沒有</p>')).toBeNull()
    })

    it('正在打字或有沒送出的字就不重新載入', () => {
        document.body.innerHTML = '<textarea></textarea>'
        const t = document.querySelector('textarea')!
        expect(hasUnsavedInput(document)).toBe(false)
        t.value = '還沒送'
        expect(hasUnsavedInput(document)).toBe(true)
        t.value = ''
        t.focus()
        expect(hasUnsavedInput(document)).toBe(true)
    })
})
