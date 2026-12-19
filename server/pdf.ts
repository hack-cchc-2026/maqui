import { MAX_DOCUMENT_PAGES } from '../lib/document-limits'
import { createCanvas } from '@napi-rs/canvas'
import { join, sep } from 'node:path'
import type { Rect } from '../lib/types'

export { samples, sampleReading } from './pdf-samples'
export { renderRdi } from './pdf-emit'

function validRect([x, y, w, h]: Rect) {
  return (
    [x, y, w, h].every(Number.isFinite) &&
    x >= 0 &&
    y >= 0 &&
    w >= 0.005 &&
    h >= 0.005 &&
    x + w <= 1 + 1e-8 &&
    y + h <= 1 + 1e-8
  )
}

const asset = (name: string) => join(process.cwd(), 'node_modules', 'pdfjs-dist', name) + sep

export async function inspectPdf(
  bytes: Uint8Array,
  page: number,
  rect?: Rect,
): Promise<{ pages: number; text: string; image: string }> {
  if (bytes.length > 16 * 1024 ** 2) throw new Error('El archivo supera 16 MiB.')
  if (!Buffer.from(bytes.subarray(0, 5)).equals(Buffer.from('%PDF-')))
    throw new Error('Falta el encabezado de un PDF válido.')
  if (!Number.isInteger(page) || page < 1) throw new Error('El número de página debe comenzar en 1.')
  if (rect && !validRect(rect)) throw new Error('El recorte es demasiado pequeño o está fuera de la página.')
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    standardFontDataUrl: asset('standard_fonts'),
    cMapUrl: asset('cmaps'),
    wasmUrl: asset('wasm'),
    iccUrl: asset('iccs'),
    useWorkerFetch: false,
    verbosity: 0,
    stopAtErrors: true,
    maxImageSize: 25_000_000,
    canvasMaxAreaInBytes: 64 * 1024 ** 2,
  })
  try {
    const doc = await task.promise.catch((error: unknown) => {
      if (error instanceof Error && error.name === 'PasswordException')
        throw new Error('El PDF está protegido con contraseña.')
      throw new Error('No se pudo abrir el PDF. Verifica que el archivo esté completo.')
    })
    if (doc.numPages > MAX_DOCUMENT_PAGES)
      throw new Error(`El PDF supera el límite de ${MAX_DOCUMENT_PAGES} páginas.`)
    if (doc.numPages < page) throw new Error('La página solicitada no existe.')
    const leaf = await doc.getPage(page)
    const unit = leaf.getViewport({ scale: 1 })
    if (![unit.width, unit.height].every((v) => Number.isFinite(v) && v >= 1 && v <= 100_000))
      throw new Error('Dimensiones de página fuera de rango.')
    const [x, y, w, h] = rect ?? [0, 0, 1, 1]
    const scale = Math.min(
      1800 / Math.max(unit.width * w, unit.height * h),
      7200 / Math.max(unit.width, unit.height),
    )
    const viewport = leaf.getViewport({
      scale,
      offsetX: -x * unit.width * scale,
      offsetY: -y * unit.height * scale,
    })
    const canvas = createCanvas(Math.ceil(viewport.width * w), Math.ceil(viewport.height * h))
    const render = leaf.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport })
    const timeout = setTimeout(() => render.cancel(), 15000)
    try {
      await render.promise
    } catch {
      throw new Error('No se pudo dibujar la página. Reintenta con otra copia del PDF.')
    } finally {
      clearTimeout(timeout)
    }
    // Un recorte no hereda texto de otras zonas de la lámina.
    const text = rect
      ? ''
      : (await leaf.getTextContent()).items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .trim()
          .slice(0, 24000)
    return { pages: doc.numPages, text, image: canvas.toDataURL('image/png') }
  } finally {
    await task.destroy()
  }
}
