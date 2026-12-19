import { requiresHeight } from './vertical'
import { fold } from './topics'
import type { Label } from './regions'

// Only suppress the title block for technical queries. It is evidence itself
// when a professional reports a discrepancy in the drawing's title.
export const asksForTitle = (q: string) =>
  /\b(?:caratula|cajetin|vineta|titulo (?:de|del) (?:la |el )?(?:plano|lamina)|rotulo (?:del plano|de la lamina)|rotulo de plano|cuadro de rotulacion)\b/.test(
    fold(q),
  )
const header = /^(?:contenido|indice de laminas|listado de detalles|cuadro de rotulacion)\b/
const metadata =
  /^(?:fecha|arquitecto|revisor|rol de avaluo|firma|escala|dibujante|proyectista|mandante|revision|aprobacion)\b/

// Poppler -layout preserves the gaps between independent columns.
// Keep every technical label to the left of the stamp, including on the same line.
export function drawingBody(text: string) {
  const lines = text.split('\n')
  const width = lines.reduce((max, l) => Math.max(max, l.trimEnd().length), 0)
  for (const [i, line] of lines.entries()) {
    if (i < lines.length * 0.35) continue
    const at = line.search(
      /\b(?:contenido|[ií]ndice de l[aá]minas|listado de detalles|cuadro de rotulaci[oó]n)\b/i,
    )
    if (at < width * 0.6 || at < 8 || !/\s{2}$/.test(line.slice(0, at))) continue
    if (!lines.some((l) => metadata.test(fold(l.slice(Math.max(0, at - 2)).trimStart())))) continue
    return lines.map((l, j) => (j < i ? l : l.slice(0, at).trimEnd())).join('\n')
  }
  return text
}

export function titleBlock(rows: Label[]) {
  const anchor = rows.find((r) => r.x > 0.6 && r.y > 0.35 && header.test(fold(r.text)))
  if (!anchor) return
  const aligned = rows.filter((r) => Math.abs(r.x - anchor.x) < 0.038 && metadata.test(fold(r.text)))
  if (!aligned.length) return
  const start = aligned.length >= 2 ? Math.min(anchor.y, ...aligned.map((r) => r.y)) : anchor.y
  return { x: anchor.x - 0.012, y: start - 0.02 }
}

const subjects = [
  /\b(?:barandas?|pasamanos?|barandillas?)\b/,
  /\b(?:interruptores?|interruptor|apagador(?:es)?)\b/,
  /\bosb\b/,
  /\b(?:cimientos?|fundacion(?:es)?)\b/,
  /\b(?:ventanas?|ventanales?)\b/,
  /\b(?:porton(?:es)?|rejas?)\b/,
  /\b(?:puertas?)\b/,
  /\b(?:rampas?)\b/,
  /\b(?:ductos?|conductos?)\b/,
]
export function drawingSubject(query: string) {
  if (asksForTitle(query)) return
  const q = fold(query)
  return subjects.find((r) => r.test(q))
}

// A listing in the stamp does not establish that a detail is present.
// With no reliable text the visual readers retain responsibility for the decision.
export function relevance(query: string, body: string, stamp = '') {
  const subject = drawingSubject(query)
  if (!subject) return 'unknown'
  const b = fold(body)
  if (subject.test(b)) return 'match'
  if (
    subject === subjects[0] &&
    /\b(?:tub(?:o|ular)?|perfil)\b/.test(b) &&
    /(?:inoxidable|galvanizad[ao]|[ø⌀])/.test(b)
  )
    return 'match'
  // The section through a fence can show mesh, posts and an embedded
  // foundation without repeating the plan title. Keep it for visual review.
  if (
    subject === subjects[5] &&
    requiresHeight(query) &&
    /\bmalla\b/.test(b) &&
    /\b(?:tub|tubo|poste|perfil|pilar)\b/.test(b) &&
    /\b(?:n\.?t\.?n|n\.?p\.?t|terreno natural)\b/.test(b)
  )
    return 'unknown'
  if (subject.test(fold(stamp))) return 'stamp'
  if (
    b.length > 50 &&
    /\b(?:caballete|cubierta|techumbre|costanera|fundacion|baranda|interruptor|ventana|alcantarillado|cercha)\b/.test(
      b,
    )
  )
    return 'foreign'
  return 'unknown'
}
