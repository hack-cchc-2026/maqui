import { createHash } from 'node:crypto'
import { spatialIndex, type Label } from './regions'
import { MAX_DOCUMENT_PAGES } from '../lib/document-limits'
import { createCanvas } from '@napi-rs/canvas'
import { join, sep } from 'node:path'
import { z } from 'zod'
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

type Render = { pages: number; text: string; image: string; rows: Label[] }
// Next bundles /api/work and /api/file independently. Share their bounded
// content-addressed cache only within this process, never via a public URL.
const processCache = globalThis as typeof globalThis & { rdifPageRasters?: Map<string, Render> }
const cache = (processCache.rdifPageRasters ??= new Map<string, Render>())
const pending = new Map<string, Promise<Render>>()
const weight = (r: Render) =>
  r.image.length + r.text.length + r.rows.reduce((n, row) => n + row.text.length + 96, 0)
const viewKey = (hash: string, page: number, rect?: Rect) => hash + ':' + page + ':' + JSON.stringify(rect)
const coord = z.number().min(0).max(1)
const request = z.strictObject({
  page: z.number().int().min(1).max(MAX_DOCUMENT_PAGES),
  rect: z.tuple([coord, coord, coord, coord]).refine(validRect).optional(),
  full: z.boolean(),
})
// This is a cache lookup only, after download() authorizes the exact revision.
// Never let a client initiate arbitrary server-side PDF rendering or see text metadata.
export function cachedRaster(bytes: Uint8Array, header: string) {
  if (header.length > 256) return
  let raw: unknown
  try {
    raw = JSON.parse(header)
  } catch {
    return
  }
  const parsed = request.safeParse(raw)
  if (!parsed.success) return
  const { page, rect, full } = parsed.data
  const hash = createHash('sha256').update(bytes).digest('hex')
  const view = cache.get(viewKey(hash, page, rect))
  if (!view) return
  if (!full) return { image: view.image }
  const sheet = cache.get(viewKey(hash, page))
  if (!rect || !sheet || sheet.pages !== 1 || page !== 1) return
  return { image: sheet.image, detail: view.image, numPages: 1 as const }
}

export async function inspectPdf(
  bytes: Uint8Array,
  page: number,
  rect?: Rect,
  focusCodes: string[] = [],
  query = '',
) {
  if (bytes.length > 16 * 1024 ** 2) throw new Error('El archivo supera 16 MiB.')
  if (!Buffer.from(bytes.subarray(0, 5)).equals(Buffer.from('%PDF-')))
    throw new Error('Falta el encabezado de un PDF válido.')
  if (!Number.isInteger(page) || page < 1) throw new Error('El número de página debe comenzar en 1.')
  if (rect && !validRect(rect)) throw new Error('El recorte es demasiado pequeño o está fuera de la página.')
  const key = viewKey(createHash('sha256').update(bytes).digest('hex'), page, rect)
  let rendered = cache.get(key)
  if (!rendered) {
    const job = pending.get(key) ?? renderPdf(bytes, page, rect).finally(() => pending.delete(key))
    pending.set(key, job)
    rendered = await job
  }
  cache.delete(key)
  cache.set(key, rendered)
  let usage = [...cache.values()].reduce((n, r) => n + weight(r), 0)
  for (const [id, entry] of cache) {
    if (cache.size <= 40 && usage <= 24_000_000) break
    cache.delete(id)
    usage -= weight(entry)
  }
  const { rows, ...view } = rendered
  return { ...view, ...spatialIndex(rows, focusCodes, query) }
}

async function renderPdf(bytes: Uint8Array, page: number, rect?: Rect): Promise<Render> {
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
    const items = rect ? [] : (await leaf.getTextContent()).items
    const text = items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .trim()
      .slice(0, 24000)
    const rows: Label[] = []
    for (const item of items) {
      if (!('str' in item) || !item.str.trim()) continue
      const [x, y] = unit.convertToViewportPoint(item.transform[4], item.transform[5])
      if (x >= 0 && x <= unit.width && y >= 0 && y <= unit.height) {
        const [a, b] = item.transform
        const [dx, dy] = unit.convertToViewportPoint(item.transform[4] + a, item.transform[5] + b)
        // PDF.js supplies advance and glyph height in page units. Derive
        // the text box in the rotated viewport before normalizing either axis.
        const norm = Math.hypot(dx - x, dy - y)
        const ux = (dx - x) / norm,
          uy = (dy - y) / norm
        const vertical = Math.abs(dy - y) > 5 * Math.abs(dx - x)
        let uprightBox: Rect | undefined
        if (vertical && Math.abs(ux) < 0.025 && item.width > 0 && item.height > 0) {
          const end = item.width * unit.scale,
            height = item.height * unit.scale
          const xs = [],
            ys = []
          for (const along of [0, end]) {
            for (const across of [-0.22 * height, 0.96 * height]) {
              xs.push((x + ux * along + uy * across) / unit.width)
              ys.push((y + uy * along - ux * across) / unit.height)
            }
          }
          uprightBox = [
            Math.min(...xs),
            Math.min(...ys),
            Math.max(...xs) - Math.min(...xs),
            Math.max(...ys) - Math.min(...ys),
          ]
        }
        rows.push({
          text: item.str.trim().slice(0, 240),
          x: x / unit.width,
          y: y / unit.height,
          vertical,
          uprightBox,
          w: item.width / unit.width,
          h: item.height / unit.height,
          sideways: dx < x || Math.abs(dy - y) > Math.abs(dx - x) * 0.12,
        })
      }
      if (rows.length >= 10000) break
    }
    return { pages: doc.numPages, text, image: canvas.toDataURL('image/png'), rows }
  } finally {
    await task.destroy()
  }
}
