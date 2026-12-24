// PDF 只画第一页当封面。按需加载：没有 PDF 上架时，pdf.js 的代码一行都不跑。
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.min.mjs'
// @ts-expect-error 以文本进包，见 build.mjs
import workerSource from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?text'

export async function firstPage(bytes: Uint8Array): Promise<{ canvas: HTMLCanvasElement; title: string; author: string } | null> {
  const url = URL.createObjectURL(new Blob([workerSource as string], { type: 'text/javascript' }))
  const worker = new Worker(url, { type: 'module' })
  const port = new pdfjs.PDFWorker({ port: worker as unknown as null })
  // pdf.js 会把传进去的字节搬走，给它一份副本
  const task = pdfjs.getDocument({ data: bytes.slice(), worker: port })
  try {
    const doc = await task.promise
    const info = ((await doc.getMetadata().catch(() => null))?.info ?? {}) as { Title?: string; Author?: string }
    const page = await doc.getPage(1), base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: 480 / base.width })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height)
    await page.render({ canvas, viewport } as Parameters<typeof page.render>[0]).promise
    // 很多 PDF 的标题栏里是「Microsoft Word - xxx」或文件名，这种不如用文件名
    const title = (info.Title ?? '').trim()
    return { canvas, title: /^(untitled|microsoft |无标题|.*\.(docx?|pdf|indd|tex)$)/i.test(title) ? '' : title, author: (info.Author ?? '').trim() }
  } catch { return null } finally {
    await task.destroy().catch(() => {})
    port.destroy(); worker.terminate(); URL.revokeObjectURL(url)
  }
}
