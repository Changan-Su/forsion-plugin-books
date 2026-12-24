// PDF 只画第一页当封面。按需加载：没有 PDF 上架时，pdf.js 的代码一行都不跑。
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.min.mjs'
// @ts-expect-error 以文本进包，见 build.mjs
import workerSource from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?text'

export async function firstPage(bytes: Uint8Array): Promise<{ canvas: HTMLCanvasElement; title: string; author: string } | null> {
  const url = URL.createObjectURL(new Blob([workerSource as string], { type: 'text/javascript' }))
  let worker: Worker | null = null, port: { destroy(): void } | null = null, task: { destroy(): Promise<void> } | null = null
  try {
    worker = new Worker(url, { type: 'module' })
    const p = new pdfjs.PDFWorker({ port: worker as unknown as null })
    port = p
    // pdf.js 会把传进去的字节搬走，给它一份副本
    const task_ = pdfjs.getDocument({ data: bytes.slice(), worker: p })
    task = task_
    const doc = await task_.promise
    const info = ((await doc.getMetadata().catch(() => null))?.info ?? {}) as { Title?: string; Author?: string }
    const page = await doc.getPage(1), base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: Math.min(480 / base.width, 1600 / base.height) })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height)
    await page.render({ canvas, viewport } as Parameters<typeof page.render>[0]).promise
    // 很多 PDF 的标题栏里是「Microsoft Word - xxx」或文件名，这种不如用文件名
    const title = (info.Title ?? '').trim()
    return { canvas, title: /^(untitled|microsoft |无标题|.*\.(docx?|pdf|indd|tex)$)/i.test(title) ? '' : title, author: (info.Author ?? '').trim() }
  } catch { return null } finally {
    await task?.destroy().catch(() => {})
    port?.destroy(); worker?.terminate(); URL.revokeObjectURL(url)
  }
}
