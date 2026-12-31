// src/components/inbox/inboxCreate.ts
//
// 在收件匣新增卡片（開發 5 第一期「補充」）：「＋ 新增」選單、上傳檔案、貼上、拖進來。
// 原本這些都寫在 WhiteboardTools，收件匣不畫白板以後要自己有。
// 卡片照樣建在收件匣白板的 editor 裡（畫布看不到，位置只是備用：排在既有內容右邊）。

import type { Editor, TLShapeId } from 'tldraw'
import { createShapeId } from 'tldraw'
import type { TLCardShape, TableRow } from '../card-shape/type/CardShape'
import * as imageStore from '../../platform/imageStore'
import { selectFilesForInbox, saveDroppedFile } from '../../platform/fileStore'
import type { FilePickResult } from '../../platform/fileStore'
import { imageCardSize } from '../../utils/imageCardSize'
import { compressImage, readAsDataUrl } from '../../utils/compressImage'
import { getEmbedData, fetchLinkMeta, normalizeUrl } from '../card-shape/utils/embedUtils'
import { markdownToHtml } from '../../utils/markdownImport'
import { plainTextToHtml } from '../../utils/snapshotPatch'
import { classifyDropFile, NEW_SWATCH_HEX } from '../../utils/inboxModel'

export type NewCardKind = 'text' | 'image' | 'link' | 'todo' | 'table' | 'color'

const BASE = {
    image: null, todos: [], url: '', linkEmbedUrl: null,
    state: 'idle', color: 'none', cardStatus: 'none', priority: 'none', tags: [],
} as const

/** 新卡在（看不到的）畫布上的位置：既有內容右邊，一張一列往下排，不重疊 */
function nextSlot(editor: Editor): { x: number; y: number } {
    const shapes = editor.getCurrentPageShapes()
    if (shapes.length === 0) return { x: 100, y: 100 }
    const right = Math.max(...shapes.map(s => s.x + (((s.props as { w?: number }).w) ?? 240)))
    return { x: right + 40, y: 100 }
}

function create(editor: Editor, props: Record<string, unknown>, w: number, h: number): TLShapeId {
    const id = createShapeId()
    editor.createShape({ id, type: 'card', ...nextSlot(editor), props: { ...BASE, todos: [], tags: [], ...props, w, h } as unknown as TLCardShape['props'] })
    return id
}

export function createTextCard(editor: Editor, html = ''): TLShapeId {
    return create(editor, { type: 'text', text: html }, 280, 320)
}

export function createTodoCard(editor: Editor): TLShapeId {
    return create(editor, { type: 'todo', text: '', todos: [{ id: `todo_${Date.now()}`, text: '', checked: false, dueDate: null }] }, 280, 160)
}

/** 空白連結卡（url 空白＝詳情直接進入輸入網址） */
export function createEmptyLinkCard(editor: Editor): TLShapeId {
    return create(editor, { type: 'link', text: '', url: '', state: 'editing' }, 280, 200)
}

export function createTableCard(editor: Editor, cols = 3): TLShapeId {
    const ts = Date.now()
    const header: TableRow = { id: `row_${ts}_0`, cells: Array.from({ length: cols }, (_, i) => ({ id: `cell_${ts}_0_${i}`, content: `欄位 ${i + 1}` })) }
    const rows: TableRow[] = Array.from({ length: 3 }, (_, r) => ({
        id: `row_${ts}_${r + 1}`,
        cells: Array.from({ length: cols }, (_, c) => ({ id: `cell_${ts}_${r + 1}_${c}`, content: '' })),
    }))
    return create(editor, { type: 'table', text: '', tableCols: cols, tableData: [header, ...rows] }, 400, 180)
}

export function createColorCard(editor: Editor): TLShapeId {
    return create(editor, { type: 'color', text: '', swatches: [{ id: `sw_${Date.now()}`, hex: NEW_SWATCH_HEX, name: '' }] }, 280, 200)
}

/** 圖片（data URL 或遠端網址）→ 壓縮 → 存檔 → 圖片卡；存檔失敗時照白板的做法退回存在 snapshot 裡 */
export async function createImageCardFromDataUrl(editor: Editor, dataUrl: string): Promise<TLShapeId> {
    const compressed = dataUrl.startsWith('data:') ? await compressImage(dataUrl) : dataUrl
    const storedName = await imageStore.saveImage(compressed)
    const { w, h } = await imageCardSize(compressed)
    return create(editor, storedName
        ? { type: 'image', text: '', image: null, storedName }
        : { type: 'image', text: '', image: compressed }, w, h)
}

export function createFileCard(editor: Editor, f: FilePickResult): TLShapeId {
    return create(editor, {
        type: 'file', text: '', storedName: f.storedName, originalName: f.originalName, fileSize: f.size, fileExt: f.ext,
    }, 160, 180)
}

/** 網址 → 連結卡，先建卡再抓標題和縮圖（同白板的貼上） */
export function createLinkCardFromUrl(editor: Editor, rawUrl: string): TLShapeId {
    const url = normalizeUrl(rawUrl)
    const embedData = getEmbedData(url)
    const id = create(editor, { type: 'link', text: '', url, linkEmbedUrl: embedData.embedUrl }, embedData.isEmbeddable ? 400 : 280, embedData.isEmbeddable ? 300 : 200)
    void fetchLinkMeta(url, embedData).then(meta => {
        if (!editor.getShape(id)) return
        const patch = {
            ...(meta.title && { title: meta.title }),
            ...(meta.description && { description: meta.description }),
            ...(meta.thumbnail && { thumbnail: meta.thumbnail }),
        }
        if (Object.keys(patch).length) editor.updateShape<TLCardShape>({ id, type: 'card', props: patch })
    }).catch(() => { /* 抓不到標題就算了，網址還在 */ })
    return id
}

export function createTextCardFromPlain(editor: Editor, text: string): TLShapeId {
    return createTextCard(editor, plainTextToHtml(text))
}

export interface AddResult {
    ids: TLShapeId[]
    /** 失敗的檔案：「哪個檔案、為什麼」 */
    failures: { name: string; reason: string }[]
}

/** 「上傳檔案」：一次可以選多個；圖片變圖片卡，其他變檔案卡。取消＝什麼都不加 */
export async function addPickedFiles(editor: Editor): Promise<AddResult> {
    const picked = await selectFilesForInbox()
    const result: AddResult = { ids: [], failures: [] }
    for (const f of picked) {
        try {
            if (f.kind === 'error') { result.failures.push({ name: f.originalName, reason: f.error }); continue }
            if (f.kind === 'file') { result.ids.push(createFileCard(editor, f)); continue }
            const mime = f.ext === '.jpg' ? 'image/jpeg' : `image/${f.ext.slice(1)}`
            const dataUrl = await readAsDataUrl(new Blob([f.bytes], { type: mime }))
            result.ids.push(await createImageCardFromDataUrl(editor, dataUrl))
        } catch (err) {
            result.failures.push({ name: f.originalName, reason: String((err as Error)?.message ?? err) })
        }
    }
    return result
}

/** 選單的「圖片」：用網頁的選檔（可以多選），每張走圖片存檔流程 */
export async function addImageFiles(editor: Editor, files: File[]): Promise<AddResult> {
    const result: AddResult = { ids: [], failures: [] }
    for (const file of files) {
        try {
            result.ids.push(await createImageCardFromDataUrl(editor, await readAsDataUrl(file)))
        } catch (err) {
            result.failures.push({ name: file.name, reason: String((err as Error)?.message ?? err) })
        }
    }
    return result
}

/** 拖進來：圖片變圖片卡，.md 變文字卡，其他變檔案卡 */
export async function addDroppedFiles(editor: Editor, files: File[]): Promise<AddResult> {
    const result: AddResult = { ids: [], failures: [] }
    for (const file of files) {
        try {
            const kind = classifyDropFile(file.name, file.type)
            if (kind === 'image') result.ids.push(await createImageCardFromDataUrl(editor, await readAsDataUrl(file)))
            else if (kind === 'markdown') result.ids.push(createTextCard(editor, markdownToHtml(await file.text())))
            else {
                const saved = await saveDroppedFile(file)
                if (!saved) { result.failures.push({ name: file.name, reason: '這個版本不能加入檔案' }); continue }
                result.ids.push(createFileCard(editor, saved))
            }
        } catch (err) {
            result.failures.push({ name: file.name, reason: String((err as Error)?.message ?? err) })
        }
    }
    return result
}
