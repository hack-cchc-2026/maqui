import type { Doc } from '../lib/types'
import { fold } from './topics'

const terms = [
  ['accesibilidad', 'rampa', 'baranda', 'pasamanos'],
  ['escantillon', 'alero', 'tapacan'],
  ['cimiento', 'fundacion', 'hormigon', 'sobrecimiento'],
  ['interruptor', 'alumbrado', 'electrico', 'empalme'],
  ['cierre', 'cierro', 'porton', 'pomel', 'reja'],
  ['colector', 'alcantarillado', 'aguas servidas', 'domiciliaria'],
  ['ventanas', 'ventana', 'vano'],
  ['cercha', 'techumbre', 'arriostramiento', 'cubierta', 'caballete', 'hojalateria'],
  ['agua potable', 'arranque', 'medidor'],
]
const words = (text: string) =>
  fold(text)
    .split(/[^a-z0-9]+/)
    .filter(
      (t) => t.length >= 5 && !/^(planos?|detalles?|especificaciones|tecnicas|proyecto|documentos?)$/.test(t),
    )
const code = (s: string) => fold(s).replace(/[- ]0*(?=\d)/g, '')
export function rankDocuments(query: string, rows: Pick<Doc, 'title' | 'code' | 'discipline' | 'type'>[]) {
  const q = fold(query)
  const groups = terms.filter((group) => group.some((t) => q.includes(t)))
  const ids = Array.from(q.matchAll(/\b[a-z]{1,5}[- ]?\d{1,4}\b/g), (m) => code(m[0]))
  const tokens = new Set(words(query))
  return rows
    .map((row, i) => {
      const title = fold(row.title)
      const direct = words(title).filter((t) => tokens.has(t)).length
      const related = groups.filter((g) => g.some((w) => title.includes(w))).length
      const discipline = groups.filter((g) => g.some((w) => fold(row.discipline).includes(w))).length
      return { i, score: (ids.includes(code(row.code)) ? 100 : 0) + direct * 4 + related * 2 + discipline }
    })
    .sort((a, b) => b.score - a.score)
}

// A short detail copy tied to the same opening can contain a competing dimension.
export function relatedCopies(text: string, docs: Map<string, Doc>) {
  const ids = new Set(Array.from(fold(text).matchAll(/\b[a-z]{1,3}[- ]?\d{1,4}\b/g), (m) => code(m[0])))
  if (!ids.size) return []
  return [...docs]
    .filter(
      ([, d]) =>
        d.pages <= 3 &&
        /\bcopia\b/.test(fold(d.title)) &&
        Array.from(fold(d.title).matchAll(/\b[a-z]{1,3}[- ]?\d{1,4}\b/g), (m) => code(m[0])).some((id) =>
          ids.has(id),
        ),
    )
    .slice(0, 2)
}
