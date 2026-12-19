import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { MAX_DOCUMENT_PAGES } from '../lib/document-limits'

type Page = { page: number; text: string; ocr?: boolean }
type Hit = { page: number; snippet: string; score: number }

// Sin shell, archivos temporales, claves del servidor ni rutas derivadas del documento.
function pipe(exe: string, args: string[], input: Uint8Array, timeout: number) {
  return new Promise<Buffer>((resolve, reject) => {
    const child = execFile(
      exe,
      args,
      {
        encoding: 'buffer',
        timeout,
        maxBuffer: 8 * 1024 ** 2,
        killSignal: 'SIGKILL',
        env: { NODE_ENV: process.env.NODE_ENV, PATH: process.env.PATH, OMP_THREAD_LIMIT: '1' },
      },
      (error, output) => (error ? reject(error) : resolve(output)),
    )
    child.stdin?.on('error', () => {
      /* execFile notifica la salida anticipada */
    })
    child.stdin?.end(input)
  })
}

// Aislar el motor permite cancelar también el worker WASM. Modelo incluido con la app.
const recognize = `
  const {createWorker, OEM} = require('tesseract.js')
  const langPath = require('node:path').resolve('node_modules/@tesseract.js-data/spa/4.0.0_best_int')
  ;(async () => {
    const image = require('node:fs').readFileSync(0)
    const worker = await createWorker('spa', OEM.LSTM_ONLY, {langPath, cacheMethod:'none'})
    try {
      process.stdout.write((await worker.recognize(image)).data.text)
    } finally { await worker.terminate() }
  })().catch(()=>process.exit(1))
`
async function extract(bytes: Uint8Array): Promise<Page[]> {
  const data = await pipe(
    'pdftotext',
    ['-l', String(MAX_DOCUMENT_PAGES), '-layout', '-enc', 'UTF-8', '-', '-'],
    bytes,
    6000,
  )
  const pages: Page[] = data
    .toString()
    .replace(/\f$/, '')
    .split('\f')
    .map((text, i) => ({ page: i + 1, text: text.trim().slice(0, 64000) }))
  for (const leaf of pages.filter((p) => !p.text).slice(0, 2)) {
    try {
      const image = await pipe(
        'pdftoppm',
        ['-f', String(leaf.page), '-singlefile', '-scale-to', '1400', '-png', '-'],
        bytes,
        1800,
      )
      leaf.text = (await pipe(process.execPath, ['-e', recognize], image, 5000))
        .toString()
        .trim()
        .slice(0, 64000)
      leaf.ocr = true
    } catch {
      break
    } // Mantener disponible el texto nativo y la inspección visual.
  }
  return pages
}

// Se necesita el PDF autorizado completo en cada solicitud. Sin acceso por ID, nombre o hash.
const cache = new Map<string, Page[]>()
const running = new Map<string, Promise<Page[]>>()
const weight = (pages: Page[]) => pages.reduce((total, p) => total + p.text.length + 64, 0)
export async function indexPdf(bytes: Uint8Array): Promise<Page[]> {
  if (bytes.length > 16 * 1024 ** 2 || Buffer.from(bytes.subarray(0, 5)).toString() !== '%PDF-') return []
  const hash = createHash('sha256').update(bytes).digest('hex')
  const cached = cache.get(hash)
  if (cached) {
    cache.delete(hash)
    cache.set(hash, cached)
    return cached.map((p) => ({ ...p }))
  }
  const job =
    running.get(hash) ??
    extract(bytes)
      .then((pages) => {
        cache.set(hash, pages)
        let size = Array.from(cache.values()).reduce((n, p) => n + weight(p), 0)
        for (const [id, entry] of cache) {
          if (size <= 16_000_000 && cache.size <= 160) break
          size -= weight(entry)
          cache.delete(id)
        }
        return pages
      })
      .catch(() => [])
      .finally(() => running.delete(hash))
  running.set(hash, job)
  return (await job).map((p) => ({ ...p }))
}

const stop = new Set(
  (
    'para por los las del una uno que con sin como entre segun sobre bajo esta este ese esa ' +
    'plano detalle obra sede proyecto especificacion especificaciones tecnica tecnicas eett cuadro correspondiente corresponde ' +
    'indica tiene asignado asignados revisa revisar dice coincide coinciden aparece sale partida documento encuentra estructural'
  ).split(' '),
)
function tokens(text: string) {
  return (
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/\b([a-z])-?0*(\d+)\b/g, '$1$2')
      .match(/[a-z]+\d*|\d+(?:\.\d+)+|\d+[a-z]+/g) ?? []
  )
    .filter((w) => w.length > 1 && !stop.has(w))
    .map((w) => w.replace(/iones$/, 'ion').replace(/([aeiou])s$/, '$1'))
}

// Vector disperso con una dimensión compartida por familia conceptual de obra.
// Los términos literales conservan mayor peso que la proximidad semántica.
const concepts = new Map<string, string>()
for (const group of [
  'cimiento fundacion zapata cimentacion',
  'hormigon hormigones concreto hormigonado',
  'grado resistencia',
  'baranda pasamano barandilla',
  'tubo tubular tuberia',
  'techumbre cubierta techo caballete',
  'bastidor marco armazon',
  'porton portones reja',
  'cierre cierro cerco perimetral',
  'ventana ventanal vano',
  'escuadria seccion perfil',
  'diametro calibre',
  'grada peldano escalon',
  'pavimento piso',
  'muro pared tabique',
  'placa plancha tablero',
  'aislacion aislante aislamiento',
  'radier losa',
  'impermeabilizacion membrana barrera',
  'interruptor apagador',
  'griferia llave',
  'arriostramiento diagonal contraviento',
  'desague alcantarillado sanitaria',
]) {
  const words = tokens(group)
  for (const word of words) concepts.set(word, '@' + words[0])
}
function vector(text: string) {
  const counts = new Map<string, number>()
  for (const term of tokens(text)) {
    const concept = /^g\d+$/.test(term) ? '@grado' : concepts.get(term)
    counts.set(term, (counts.get(term) ?? 0) + 1)
    if (concept) counts.set(concept, (counts.get(concept) ?? 0) + 1)
  }
  return counts
}
const vectors = new Map<string, Map<string, number>>()
function pageVector(text: string) {
  const key = createHash('sha256').update(text).digest('hex')
  const prev = vectors.get(key)
  if (prev) return prev
  const v = vector(text)
  if (v.size < 1500) {
    if (vectors.size >= 800) vectors.delete(vectors.keys().next().value!)
    vectors.set(key, v)
  }
  return v
}
export function searchPages(pages: Page[], query: string, limit: number): Hit[] {
  const queryVec = vector(query.slice(0, 2000))
  if (!queryVec.size || limit <= 0) return []
  const docs = pages.map((p) => ({ ...p, v: pageVector(p.text) }))
  const weights = new Map<string, number>()
  for (const term of queryVec.keys()) {
    const freq = docs.filter((d) => d.v.has(term)).length
    const boost = term.startsWith('@') ? 0.48 : /\d/.test(term) ? 1.6 : 1
    weights.set(term, boost * Math.log(1 + (docs.length + 0.5) / (freq + 0.5)))
  }
  function score(v: Map<string, number>) {
    let sum = 0
    for (const [term, w] of weights) {
      const count = v.get(term) ?? 0
      sum += (w * (2 * count)) / (count + 1)
    }
    return sum
  }
  const hits: Hit[] = []
  for (const { page, text, v } of docs) {
    const base = score(v)
    if (!base) continue
    let best = 0,
      start = 0
    for (const m of text.matchAll(/[^\n]{1,240}/g)) {
      const heading = /^\s*\d+(?:\.\d+)+\s/.test(m[0])
      const value =
        score(vector(m[0])) * (heading ? 1.7 : 0.5) +
        score(vector(text.slice(m.index, m.index + 190))) * (heading ? 1 : 0.5)
      if (value > best) {
        best = value
        start = m.index
      }
    }
    const toc = (text.match(/\.{5,}/g)?.length ?? 0) >= 2
    hits.push({
      page,
      score: Math.round((base + best) * (toc ? 15 : 100)) / 100,
      snippet: text
        .slice(Math.max(0, start - 60), start + 480)
        .replace(/\s+/g, ' ')
        .trim(),
    })
  }
  return hits.sort((a, b) => b.score - a.score || a.page - b.page).slice(0, limit)
}
