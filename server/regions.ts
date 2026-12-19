import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import type { Rect } from '../lib/types'

export type Label = { text: string; x: number; y: number }
export type Region = { text: string; rect: Rect }

const ignored = new Set(
  'para pero como donde entre mismo misma esta este esto plano detalle detalles obra segun desde sobre antes partida cada otra otro todas todos eett hacia revisar revisando pide tiene aparece estan especificaciones aqui solo dentro hacer necesitamos necesito'.split(
    ' ',
  ),
)
const terms = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\b([a-z]{1,3})-?0*(\d+)\b/g, '$1$2')
    .replace(/\btapacan(?:es)?\b/g, 'tapaca')
    .replace(/\btubos?\b/g, 'tub')
    .replace(/\brotulo\b/g, 'contenido')
    .replace(/\bsimbologia\b/g, 'leyenda')
    .match(/[a-z]+\d*/g)
    ?.filter((w) => !ignored.has(w) && (w.length >= 4 || w === 'tub' || /\d/.test(w)))
    .map((w) => w.replace(/([aeiou])s$/, '$1')) ?? []

function contains([x, y, w, h]: Rect, p: Label) {
  return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h
}
function describe(rect: Rect, rows: Label[], anchor?: Label): Region {
  const nearby = rows.filter((row) => contains(rect, row))
  if (anchor)
    nearby.sort(
      (a, b) => Math.hypot(a.x - anchor.x, a.y - anchor.y) - Math.hypot(b.x - anchor.x, b.y - anchor.y),
    )
  const ordered = nearby
    .slice(0, 85)
    .sort((a, b) => Math.round(a.y * 240) - Math.round(b.y * 240) || a.x - b.x)
  return {
    rect,
    text: ordered
      .map((p) => p.text)
      .join(' | ')
      .slice(0, 1300),
  }
}

// Las coordenadas solo seleccionan una vista. Nunca deducir magnitudes geométricas de ellas.
export function spatialIndex(rows: Label[], codes: string[], query: string) {
  const wanted = new Set(terms(query.slice(0, 2000)))

  const labels: string[] = []
  const anchors: Label[] = []
  const matches: { row: Label; keys: string[] }[] = []
  const freq = new Map<string, number>()
  for (const row of rows) {
    const code = row.text.toUpperCase().match(/^([A-Z]{1,3})[- ]?0*(\d+)\b/)
    if (code && codes.includes(code[1] + code[2])) {
      labels.push(
        code[1] + code[2] + ' en x=' + Math.round(100 * row.x) + '%, y=' + Math.round(100 * row.y) + '%',
      )
      anchors.push(row)
    }
    if (!wanted.size) continue
    const keys = [...new Set(terms(row.text).filter((k) => wanted.has(k)))]
    if (!keys.length) continue
    for (const k of keys) freq.set(k, (freq.get(k) ?? 0) + 1)
    matches.push({ row, keys })
  }
  const regions: Region[] = []
  if (anchors.length && anchors.length <= 10 && !wanted.has('contenido')) {
    const xs = anchors.map((a) => a.x),
      ys = anchors.map((a) => a.y)
    const left = Math.max(0, Math.min(...xs) - 0.1),
      top = Math.max(0, Math.min(...ys) - 0.24)
    const width = Math.min(1, Math.max(...xs) + 0.14) - left,
      height = Math.min(1, Math.max(...ys) + 0.17) - top
    if (width > 0.05 && height > 0.05 && width * height < 0.45)
      regions.push(describe([left, top, width, height], rows))
  }
  // Agrupar llamadas cercanas. La carátula suele repetir los títulos de los detalles.
  const weight = (k: string) => 1 / Math.sqrt(freq.get(k) ?? 1)
  const shortlist = matches
    .map(({ row, keys }) => ({ row, keys, score: keys.reduce((sum, k) => sum + weight(k), 0) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 160)
  for (const candidate of shortlist) {
    const { row } = candidate
    if (candidate.keys.includes('contenido')) candidate.score += 3
    if (wanted.has('diametro') && /[øØ⌀]/.test(row.text)) candidate.score += 3
    const context = new Set<string>()
    for (const other of shortlist) {
      if (Math.abs(other.row.x - row.x) < 0.12 && Math.abs(other.row.y - row.y) < 0.14)
        for (const k of other.keys) context.add(k)
    }
    candidate.score += Array.from(context).reduce((sum, k) => sum + weight(k), 0)
    if (row.x > 0.81 && row.y > 0.75 && !wanted.has('contenido')) candidate.score *= 0.35
  }
  for (const { row } of shortlist.sort((a, b) => b.score - a.score)) {
    if (regions.length >= 4) break
    if (regions.some((r) => contains(r.rect, row))) continue
    const rect: Rect = [
      Math.min(0.72, Math.max(0, row.x - 0.125)),
      Math.min(0.68, Math.max(0, row.y - 0.18)),
      0.28,
      0.32,
    ]
    regions.push(describe(rect, rows, row))
  }
  return { focus: regions[0]?.rect, regions, labels: labels.slice(0, 10) }
}

// Proceso aislado para poder terminar el worker WASM incluso ante imágenes complejas.
// Datos de idioma locales, sin caché de disco, red ni credenciales heredadas.
const recognize = `
const { createWorker, OEM, PSM }=require('tesseract.js')
const langPath=require('node:path').resolve('node_modules/@tesseract.js-data/spa/4.0.0_best_int')
;(async()=>{
 const png=require('node:fs').readFileSync(0)
 const worker=await createWorker('spa',OEM.LSTM_ONLY,{langPath,cacheMethod:'none'})
 try{
  await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT})
  process.stdout.write((await worker.recognize(png)).data.text)
 }finally{await worker.terminate()}
})().catch(()=>process.exit(1))
`
const ocrCache = new Map<string, Promise<string>>()
let active = 0
export async function ocrZoom(image: string): Promise<string> {
  const prefix = 'data:image/png;base64,'
  if (!image.startsWith(prefix) || image.length > 12_000_000) return ''
  const bytes = Buffer.from(image.slice(prefix.length), 'base64')
  if (
    bytes.length < 24 ||
    bytes.readUInt32BE(0) !== 0x89504e47 ||
    bytes.readUInt32BE(16) > 1801 ||
    bytes.readUInt32BE(20) > 1801
  )
    return ''
  const hash = createHash('sha256').update(bytes).digest('hex')
  const existing = ocrCache.get(hash)
  if (existing) return existing
  if (active >= 4) return ''
  active++
  const result = new Promise<string>((resolve) => {
    const proc = execFile(
      process.execPath,
      ['-e', recognize],
      {
        timeout: 5000,
        killSignal: 'SIGKILL',
        maxBuffer: 128 * 1024,
        env: { NODE_ENV: process.env.NODE_ENV, OMP_THREAD_LIMIT: '1' },
      },
      (err, output) => resolve(err ? '' : output.trim().slice(0, 4000)),
    )
    proc.stdin?.on('error', () => resolve(''))
    proc.stdin?.end(bytes)
  })
    .catch(() => '')
    .finally(() => {
      active--
    })
  if (ocrCache.size >= 64) ocrCache.delete(ocrCache.keys().next().value!)
  ocrCache.set(hash, result)
  const text = await result
  if (!text) ocrCache.delete(hash)
  return text
}
