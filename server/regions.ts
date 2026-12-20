import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { asksForTitle, titleBlock, relevance } from './drawing'
import { sectionFocus } from './vertical'
import { fold } from './topics'
import type { Rect } from '../lib/types'

export type Label = {
  text: string
  x: number
  y: number
  vertical?: boolean
  w?: number
  h?: number
  sideways?: boolean
  uprightBox?: Rect
}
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
    .replace(/\bw\.?\s*c\b\.?/g, 'wc')
    .replace(/\bdesc\.(?=\s|$)/g, 'descarga')
    .replace(/\b([a-z]{1,3})-?0*(\d+)\b/g, '$1$2')
    .replace(/\btapacan(?:es)?\b/g, 'tapaca')
    .replace(/\b(?:pasamanos?|barandillas?)\b/g, 'baranda')
    .replace(/\b(?:tubular|tubos?)\b/g, 'tub')
    .replace(/\brotulo\b/g, 'contenido')
    .replace(/\bsimbologia\b/g, 'leyenda')
    .match(/[a-z]+\d*/g)
    ?.filter(
      (w) => !ignored.has(w) && (w.length >= 4 || w === 'wc' || w === 'tub' || w === 'osb' || /\d/.test(w)),
    )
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

// Candidate vertical strings beside a uniquely labelled window elevation.
// Coordinates only associate printed labels. They never give a distance or unit.
export type VerticalHint = { code: string; lower: string; upper: string; total: string }
export function verticalHints(rows: Label[], codes: string[]): VerticalHint[] {
  const hints: VerticalHint[] = []
  const numbers = rows.filter((r) => r.vertical && /^\d{1,5}(?:[.,]\d{1,4})?$/.test(r.text))
  for (const code of new Set(codes.filter((c) => /^V\d+$/.test(c)).slice(0, 12))) {
    const labels = rows.filter((r) => r.text.toUpperCase().match(/^V[- ]?0*(\d+)\b/)?.[1] === code.slice(1))
    if (labels.length !== 1) continue
    const anchor = labels[0]
    if (
      !rows.some(
        (r) =>
          /\bventana/i.test(r.text) && Math.abs(r.x - anchor.x) < 0.045 && Math.abs(r.y - anchor.y) < 0.035,
      )
    )
      continue
    const nearby = numbers.filter(
      (r) => r.x >= anchor.x - 0.04 && r.x <= anchor.x + 0.012 && r.y < anchor.y && r.y >= anchor.y - 0.25,
    )
    if (nearby.length !== 3) continue
    const [upper, total, lower] = nearby.sort((a, b) => a.y - b.y)
    if (
      Math.abs(upper.x - lower.x) > 0.002 ||
      Math.abs(total.x - upper.x) < 0.003 ||
      total.y - upper.y < 0.003 ||
      lower.y - total.y < 0.003
    )
      continue
    hints.push({ code, lower: lower.text, upper: upper.text, total: total.text })
  }
  return hints
}

// Keep adjacent elevations together, with their top dimensions and bottom captions.
// Fall back to the general search window for scattered or ambiguous labels.
function elevationFocus(rows: Label[], anchors: Label[], hints: VerticalHint[]): Rect | undefined {
  if (!hints.length || anchors.length !== hints.length) return
  const xs = anchors.map((r) => r.x),
    ys = anchors.map((r) => r.y)
  if (Math.max(...ys) - Math.min(...ys) > 0.035 || Math.max(...xs) - Math.min(...xs) > 0.42) return
  const right = Math.max(...xs)
  const top = Math.min(...ys)
  const x = Math.max(0, Math.min(...xs) - 0.035),
    y = Math.max(0, top - 0.185)
  const adjacent = rows.filter(
    (r) =>
      r.vertical &&
      r.x > right + 0.067 &&
      r.x < right + 0.14 &&
      r.y >= y &&
      r.y < top &&
      /^\d+(?:[.,]\d+)?$/.test(r.text),
  )
  const end = Math.min(1, right + 0.131, ...adjacent.map((r) => r.x - 0.009))
  return [x, y, end - x, Math.min(1, Math.max(...ys) + 0.026) - y]
}

// Margins are fractions of the page. A short legend needs the neighbouring
// rows and symbol, a leader callout needs more of the construction to its left.
function calloutBox(row: Label, rows: Label[], stamp?: { x: number; y: number }): Rect {
  const t = fold(row.text)
  const legend =
    /\d+\s*\/\s*\d+/.test(t) &&
    rows.some(
      (r) => Math.abs(r.x - row.x) < 0.06 && r.y <= row.y && /\b(?:simbologia|leyenda)\b/.test(fold(r.text)),
    )
  const technical = /(?:[ø⌀]|\bg[ -]?\d+|\d\s*(?:mm|cm|lb)\b)/.test(t)
  const line = Math.min(0.012, Math.max(0.003, row.h || 0.006))
  const w = Math.min(0.17, row.w || 0.05)
  let left = 0.125,
    top = 0.18,
    right = 0.155,
    bottom = 0.14
  if (legend) {
    left = 0.032
    right = Math.max(0.078, w + 0.026)
    top = Math.max(0.04, line * 6)
    bottom = top
  } else if (technical) {
    left = Math.max(0.085, line * 19)
    right = w + 0.025
    top = Math.max(0.065, line * 12)
    bottom = Math.max(0.099, line * 21)
    if (/\bg[ -]?\d+/.test(t)) bottom = Math.max(bottom, 0.14)
    const cluster = rows.filter(
      (r) =>
        Math.abs(r.x - row.x) < 0.075 &&
        Math.abs(r.y - row.y) < 0.052 &&
        /[ø⌀]|\d\s*(?:mm|cm|lb)\b/.test(fold(r.text)),
    )
    if (cluster.length > 1) {
      left += Math.max(0, ...cluster.map((r) => row.x - r.x))
      right = Math.max(right, ...cluster.map((r) => r.x - row.x + (r.w || 0.05) + 0.022))
      bottom = Math.max(bottom, ...cluster.map((r) => r.y - row.y + 0.088))
    }
  }
  // Keep the identity of the detail when the proposed edge cuts through
  // its caption. Include the adjacent detail number, never a distant title.
  if (technical && !legend) {
    const captions = rows.filter(
      (r) =>
        r.w &&
        !r.sideways &&
        !r.vertical &&
        /^detalle\b/.test(fold(r.text)) &&
        r.y >= row.y &&
        r.y <= row.y + bottom &&
        r.x < row.x - left &&
        r.x + r.w > row.x - left &&
        row.x - left - r.x < 0.04,
    )
    if (captions.length === 1) left = row.x - captions[0].x + 0.018
  }
  const x = Math.max(0, row.x - left),
    y = Math.max(0, row.y - top)
  const edge = stamp && row.y + bottom > stamp.y && row.x + w < stamp.x ? stamp.x : 1
  return [x, y, Math.min(edge, row.x + right) - x, Math.min(1, row.y + bottom) - y]
}

// Highlight only literal, corroborated labels. No inferred distances, text
// overlays or modifications to the image passed to either reader.
export function highlights(rows: Label[], area: Rect, claim: string): Rect[] {
  const [x, y, w, h] = area
  const normal = (s: string) =>
    fold(s)
      .replace(/(\d),(?=\d)/g, '$1.')
      .replace(/(\d)\.0+(?=\D|$)/g, '$1')
      .replace(/(\.\d*?[1-9])0+(?=\D|$)/g, '$1')
      .replace(/(\d)\s+(?=mm\b|cm\b|m\b)/g, '$1')
      .replace(/\bg[- ]+(?=\d)/g, 'g')
  const numbers = (s: string) => normal(s).match(/(?:\bg\d+|\d+\/\d+|\d+(?:\.\d+)?(?:mm|cm|m|lb)?)/g) ?? []
  const facts = new Set(numbers(claim))
  const marks: Rect[] = []
  const repeated = new Set<string>()
  for (const r of rows) {
    if (!r.w || !r.h || r.text.length > 85 || !contains(area, r)) continue
    if (r.vertical ? !r.uprightBox : r.sideways) continue
    if (repeated.has(normal(r.text))) continue
    const values = numbers(r.text)
    if (
      !values.some(
        (v) =>
          (facts.has(v) && /^(?:g\d+|\d+\/\d+|\d+(?:\.\d+)?(?:mm|cm|m|lb))$/.test(v)) ||
          (/^\d+[.,]\d+$/.test(r.text) && facts.has(v + 'm')),
      )
    )
      continue
    const [bx, by, bw, bh] = r.uprightBox ?? [r.x, r.y - r.h * 1.09, r.w, r.h * 1.38]
    const px = r.vertical ? 0.00055 : 0.0016
    const py = r.vertical ? 0.0018 : 0
    const l = (bx - x - px) / w,
      t = (by - y - py) / h,
      rw = (bw + 2 * px) / w,
      rh = (bh + 2 * py) / h
    if (l >= 0 && t >= 0 && l + rw <= 1 && t + rh <= 1 && rw < 0.9 && rh < 0.3 && marks.length < 6) {
      marks.push([l, t, rw, rh])
      repeated.add(normal(r.text))
    }
  }
  return marks
}

// Las coordenadas solo seleccionan una vista. Nunca deducir magnitudes geométricas de ellas.
// Frame repeated callouts together, including those with different values.
// Their proximity helps select a view, never assign a diameter to a fixture.
function diameterGroup(matches: { row: Label; keys: string[] }[], rows: Label[]): Rect | undefined {
  for (const key of ['wc', 'lavamanos', 'lavaplato', 'sumidero', 'descarga', 'bajada', 'ramal']) {
    const points = matches.filter((m) => m.keys.includes(key)).map((m) => m.row)
    if (points.length < 2 || points.length > 12) continue
    const x = Math.max(0, Math.min(...points.map((r) => r.x)) - 0.065)
    const y = Math.max(0, Math.min(...points.map((r) => r.y)) - 0.055)
    const right = Math.min(1, Math.max(...points.map((r) => r.x + (r.w || 0.04))) + 0.065)
    const bottom = Math.min(1, Math.max(...points.map((r) => r.y)) + 0.06)
    const box: Rect = [x, y, right - x, bottom - y]
    if (box[2] > 0.48 || box[3] > 0.48) continue
    if (rows.some((r) => contains(box, r) && /\d\s*(?:mm|cm)\b/i.test(r.text))) return box
  }
}

export function spatialIndex(rows: Label[], codes: string[], query: string) {
  const wanted = new Set(terms(query.slice(0, 2000)))
  const titleQuery = asksForTitle(query)
  const stamp = titleQuery ? undefined : titleBlock(rows)
  const body = stamp ? rows.filter((r) => r.x < stamp.x || r.y < stamp.y) : rows
  const fit = relevance(
    query,
    body.map((r) => r.text).join(' '),
    stamp
      ? rows
          .filter((r) => r.x >= stamp.x && r.y >= stamp.y)
          .map((r) => r.text)
          .join(' ')
      : '',
  )
  rows = body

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
  if (!titleQuery && wanted.has('diametro')) {
    const group = diameterGroup(matches, rows)
    if (group) regions.push(describe(group, rows))
  }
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
    if (candidate.keys.length >= 2) candidate.score += 1.5
    if (
      /\d/.test(row.text) &&
      candidate.keys.some((k) => ['interruptor', 'osb', 'cimiento', 'tub', 'baranda'].includes(k))
    )
      candidate.score += 2
    if (candidate.keys.includes('contenido')) candidate.score += 3
    if (wanted.has('diametro') && /[øØ⌀]/.test(row.text)) candidate.score += 5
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
    const rect = calloutBox(row, rows, stamp)
    regions.push(describe(rect, rows, row))
  }
  const hints = verticalHints(rows, codes)
  const section = titleQuery ? undefined : sectionFocus(rows, query, stamp?.x)
  if (section) regions.unshift(describe(section, rows))
  return {
    focus:
      fit === 'stamp' ? undefined : (section ?? elevationFocus(rows, anchors, hints) ?? regions[0]?.rect),
    fit,
    // Kept on the server only. A crop never inherits unrelated page text.
    detailRows: (rect: Rect) => rows.filter((r) => contains(rect, r)),
    inStamp: ([x, y, w, h]: Rect) => !!stamp && x + w * 0.12 >= stamp.x && y + h * 0.12 >= stamp.y,
    regions,
    labels: labels.slice(0, 10),
    verticalHints: hints,
  }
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
