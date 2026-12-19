import type { PDFPageProxy } from 'pdfjs-dist'

// Solo la portada. El texto es una pista para catalogar, nunca evidencia para una RDI.
export async function scanPage(page: PDFPageProxy) {
  const size = page.getViewport({ scale: 1 })
  const max = Math.max(size.width, size.height)
  if (!Number.isFinite(max) || max < 1 || max > 100000) throw Error('Dimensiones no válidas.')
  const viewport = page.getViewport({ scale: 2000 / max })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const task = page.render({ canvas, viewport })
  const cancel = setTimeout(() => task.cancel(), 15000)
  try {
    await task.promise
  } finally {
    clearTimeout(cancel)
  }
  const { createWorker, OEM, PSM } = await import('tesseract.js')
  const base = location.origin + '/ocr'
  const worker = await createWorker('spa', OEM.LSTM_ONLY, {
    workerPath: base + '/worker.min.js',
    workerBlobURL: false,
    corePath: base,
    langPath: base,
    cacheMethod: 'none',
  })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT })
    const out = await Promise.race([
      worker.recognize(canvas),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error('Tiempo de OCR agotado.')), 30000)
      }),
    ])
    return out.data.text.slice(0, 16000)
  } finally {
    clearTimeout(timer)
    await worker.terminate()
    canvas.width = 0
  }
}
