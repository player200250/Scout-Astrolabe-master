// src/utils/compressImage.ts
//
// 貼上／拖入／選圖的圖片先壓縮（長邊最多 1200px；有透明的 PNG 保留 PNG，其餘轉 JPEG 0.8），再交給 imageStore 存檔。
// 原本寫在 WhiteboardTools，收件匣新版（開發 5）也要用，抽出來共用。

export async function compressImage(dataUrl: string): Promise<string> {
    return new Promise(resolve => {
        let settled = false
        const done = (result: string) => { if (!settled) { settled = true; resolve(result) } }
        setTimeout(() => done(dataUrl), 5000)
        const img = new Image()
        img.onload = () => {
            const MAX = 1200
            let { width, height } = img
            if (width > MAX || height > MAX) {
                if (width > height) { height = Math.round(height * MAX / width); width = MAX }
                else { width = Math.round(width * MAX / height); height = MAX }
            }
            const canvas = document.createElement('canvas')
            canvas.width = width; canvas.height = height
            const ctx = canvas.getContext('2d')!
            ctx.drawImage(img, 0, 0, width, height)
            // Preserve transparency for PNG; convert to JPEG otherwise
            if (dataUrl.startsWith('data:image/png')) {
                const px = ctx.getImageData(0, 0, width, height).data
                for (let i = 3; i < px.length; i += 4) {
                    if (px[i] < 255) { done(canvas.toDataURL('image/png')); return }
                }
            }
            done(canvas.toDataURL('image/jpeg', 0.8))
        }
        img.onerror = () => done(dataUrl)
        img.src = dataUrl
    })
}

/** File／Blob → data URL */
export function readAsDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result as string)
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(blob)
    })
}
