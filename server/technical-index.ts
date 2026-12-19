import type { Doc, IndexedPage } from '../lib/types'
import { fold } from './topics'
import { drawingBody } from './drawing'

// Keep literal locators and units. They narrow the search, never establish
// that a dimension belongs to an element or that two quantities agree.
const item = /(?<![\d.,])\b\d{1,3}(?:\.\d{1,3}){1,6}\b(?![.,]\d|\s*(?:m|cm|mm|kg|mpa)\b)/g
const code = /\b(?:v|p|pv|pt|m|d|e|f|c|t|vt|ve|vp|pl|cv|pilar|viga|poste|camara|eje)[- ]?\d{1,4}[a-z]?\b/g
const element =
  /\b(?:ventanas?|puertas?|rejas?|cierros?|cierres?|tabiques?|pilar(?:es)?|vigas?|losas?|pavimentos?|veredas?|ciclovias?|caballete|cubierta|techumbre|interruptor(?:es)?|enchufes?|barandas?|pasamanos|rampas?|ductos?|tableros?|zapatas?|cimientos?|radier|sobrecimientos?|canerias?|tuberias?|colectores?|valvulas?|muros?|canalizacion(?:es)?|fundacion(?:es)?|escaleras?|celosias?|cerchas?|canaletas?|bajadas?)\b/g
const properties =
  /\b(?:espesor(?:es)?|altura|alto|ancho|longitud|diametro|grado|resistencia|codigo|material|pendiente|hormigon|acero(?: inoxidable)?|madera|vidrio|aluminio|galvanizado|pvc|hdpe|osb|zinc|fieltro|yeso|fibrocemento|aislacion|lana mineral|polietileno|g[- ]?\d{1,3}|\d{1,3}\/\d{1,3}|(?<![\d.,])\d+(?:[.,]\d+)?[ \t]*(?:mm|cm|m|kg|mpa|kw|kva|mm2|m2|m3|v|a))\b/g
const forum =
  /\b(?:preguntas y respuestas|respuestas? (?:a (?:las )?)?(?:preguntas|consultas)|foro (?:de )?(?:la )?licitacion|aclaracion(?:es)? (?:n[°º.]?|de la licitacion|al proyecto)|consulta n[°º])/
const named =
  /\b(?:aclaracion(?:es)?|respuestas?|consultas? (?:de |a )?(?:licitacion|oferentes|proveedores)|foro|adendas?|circulares? aclaratorias?)\b/

export function technicalTerms(text: string) {
  const t = fold(text)
  const terms = (pattern: RegExp) => [...new Set(t.match(pattern) ?? [])].slice(0, 96)
  const codes = terms(code).map((s) => s.replace(/(?<=[a-z])[- ]?0*(?=\d)/g, ''))
  return {
    items: terms(item),
    elements: [
      ...codes,
      ...terms(element).map((s) =>
        s
          .replace(/(?:pilares|interruptores|fundaciones|canalizaciones)$/, (w) => w.slice(0, -2))
          .replace(/([aeiou])s$/, '$1'),
      ),
    ],
    properties: terms(properties).map((s) => s.replace(/\s+/g, '').replace(/^g-/, 'g')),
    forum: forum.test(t),
  }
}

export function enrich(page: Pick<IndexedPage, 'page' | 'text' | 'ocr'>): IndexedPage {
  return { ...page, terms: technicalTerms(drawingBody(page.text)) }
}
export function answerDocument(doc: Doc) {
  return named.test(fold([doc.type, doc.title, doc.code].join(' ').replaceAll('_', ' ')))
}
export function answerCandidates(docs: Map<string, Doc>) {
  return [...docs].filter(
    ([, d]) =>
      d.current &&
      (answerDocument(d) ||
        (!/norma|referencia/.test(fold(d.type)) &&
          /\b(?:otr[oa]s?|bases|administrativ[oa]s?|decreto|contrato|anexos?|actas?)\b/.test(
            fold(d.type + ' ' + d.title),
          ))),
  )
}
// A meeting date, a unit or a generic word like "altura" is insufficient
// to interrupt the professional's workflow. Keep the original page as the target.
export function answerMatch(query: ReturnType<typeof technicalTerms>, page: IndexedPage) {
  const t = page.terms
  if (query.items.some((x) => t.items.includes(x))) return true
  const codes = query.elements.filter((x) => /\d/.test(x))
  if (codes.length && t.elements.some((x) => /\d/.test(x)) && !codes.some((x) => t.elements.includes(x)))
    return false
  if (query.elements.some((x) => t.elements.includes(x) && x !== 'cierre')) return true
  if (
    query.elements.includes('cierre') &&
    t.elements.includes('cierre') &&
    !/\bcierre (?:de la licitacion|de (?:las )?ofertas|del portal)\b/.test(fold(page.text))
  )
    return true
  return query.properties.some(
    (x) =>
      /^(?:osb|hdpe|pvc|fibrocemento|polietileno|lana mineral|yeso|fieltro|g-?\d+)$/.test(x) &&
      t.properties.includes(x),
  )
}
