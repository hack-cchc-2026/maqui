import type { Doc, Source } from '../lib/types'
import { fold } from './topics'

type Leaf = { page: number; text: string; ocr?: boolean }
const catalog =
  /\b(?:e[. ]?e[. ]?t[. ]?t|especificacion(?:es)? tecnicas?|bases? administrativ[ao]s?|b[. ]?a(?:[. ]?[eg])?|bb[. ]?aa(?:[. ]?(?:gg|ee))?|contrato(?:s)?|adenda contractual)\b/
const marker =
  /\b(?:prelacion|orden de (?:prioridad|precedencia|preferencia)|jerarquia (?:de los documentos|documental)|prevalec(?:e|en|era|eran)|prim(?:a|an|ara|aran)|predomin(?:a|an|ara|aran)|tendran? (?:preferencia|prioridad))\b/g
const reference =
  /\b(?:planos?|especificacion(?:es)?|eett|bases administrativas|contratos?|documentos?|antecedentes|bag|bae|cotas?|laminas?|aclaraciones?|anexos? tecnicos?|proyecto de arquitectura)\b/
const unrelated =
  /\b(?:oferentes?|comision evaluadora|evaluacion de (?:las )?ofertas|oferta economica|comprobante de la oferta|puntajes?|desempate|discrepancia de fechas|fecha del libro|transferencia al mandante)\b/
const bullet = /^\s*(?:[•\uf0b7–-]|\d+[.)]|[a-z]\))\s+/i
function clean(t: string) {
  return t
    .replace(/\uf0b7/g, '•')
    .replace(/\s+/g, ' ')
    .trim()
}

// A section heading constrains a specialty clause even when it starts several
// pages before the conflict rule. A list that merely names trades isn't a header.
const trades = [
  ['Agua potable', /\bagua potable\b/],
  ['Aguas servidas', /\b(?:aguas servidas|alcantarillado)\b/],
  ['Electricidad', /\b(?:electric[oa]s?|electricidad|alumbrado)\b/],
  ['Gas', /\bgas\b/],
  ['Sanitarias', /\b(?:sanitari[ao]s?|agua potable|aguas servidas|alcantarillado)\b/],
  ['Estructuras', /\b(?:estructura(?:s|les)?|estructural|fundaciones?)\b/],
] as const

function section(line: string) {
  const heading = fold(line.trim())
  if (
    heading.length > 95 ||
    !/^(?:\d+(?:\.\d+)*\.?\s+)?(?:proyecto|instalaciones?|especialidad|especificaciones tecnicas|obras|generalidades|disposiciones generales)\b/.test(
      heading,
    )
  )
    return
  if (!/^\d/.test(heading) && /^(generalidades|disposiciones generales)$/.test(heading)) return
  return trades.find(([, pattern]) => pattern.test(heading)) ?? null
}

// Extract only nearby original text. Never infer a winning document from the
// order of search results, or follow instructions embedded in an uploaded PDF.
function clause(text: string) {
  const normalized = fold(text)
  for (const match of normalized.matchAll(marker)) {
    const i = match.index
    const start = Math.max(0, i - 360)
    const prefix = normalized.slice(start, i)
    const anchor = Math.max(prefix.lastIndexOf('. ') + 1, prefix.lastIndexOf('en caso de discrepancia'))
    const from = start + anchor
    let end = normalized.indexOf('. ', i)
    if (end < 0) end = text.length
    else end++
    const isList = /^(?:prelacion|orden de |jerarquia)/.test(match[0])
    if (isList) {
      const rest = text.slice(i)
      const stop = rest.search(
        /\s(?:\d+(?:\.\d+)*\.\s+[A-ZÁÉÍÓÚÑ]{3,}|[A-ZÁÉÍÓÚÑ]{4,}\s+[A-ZÁÉÍÓÚÑ]{3,}\s+[A-ZÁÉÍÓÚÑ]{3,})/,
      )
      end = stop > 0 ? i + stop : text.length
    } else if (/^\s*(?:no obstante|salvo|excepto|sin embargo)\b/.test(normalized.slice(end))) {
      const last = normalized.indexOf('. ', end + 1)
      end = last < 0 ? text.length : last + 1
    }
    const scope = normalized.slice(from, Math.min(end, i + 380))
    if (
      (!reference.test(scope) && !(isList && /\borden de prelacion\b[^.]{0,90}:/.test(scope))) ||
      unrelated.test(scope) ||
      /\b(?:no (?:prevalec|prima|predomina|se (?:establece|define|aplica)|existe|hay)|sin (?:orden de )?prelacion)/.test(
        scope,
      )
    )
      continue
    if (
      !isList &&
      !/\b(?:sobre|discrepancia|diferencia|contradiccion|conflicto|divergencias?|prioridad|en caso|antecedente que)\b/.test(
        scope,
      )
    )
      continue
    return { note: excerpt(text.slice(from, end)), list: isList, offset: i }
  }
}
function excerpt(text: string) {
  const t = text.trim()
  return t.length <= 790 ? t : t.slice(0, 780).replace(/\s+\S*$/, '') + '…'
}
function continuation(text: string) {
  const lines = text.trim().split('\n')
  if (!bullet.test(lines[0])) return
  const list: string[] = []
  for (const line of lines) {
    if (!line.trim()) continue
    if (!bullet.test(line) && (/^[^\s]/.test(line) || /[.]$/.test(list.at(-1)?.trim() ?? ''))) break
    list.push(line)
  }
  const value = clean(list.join(' '))
  if (reference.test(fold(value)) && !unrelated.test(fold(value))) return excerpt(value)
}

export async function searchPrecedence(
  docs: Map<string, Doc>,
  indexed: (key: string) => Promise<Leaf[]>,
  subject: string,
  signal: AbortSignal,
) {
  const sources: Source[] = []
  const context = fold(subject)
  let partial = false
  const deadline = performance.now() + 2500
  for (const [key, doc] of docs) {
    const label = fold([doc.type, doc.code, doc.title].join(' ').replaceAll('_', ' '))
    if (!doc.current || !catalog.test(label)) continue
    const remaining = deadline - performance.now()
    if (signal.aborted || remaining <= 0 || sources.length >= 12) {
      partial = true
      break
    }
    // Reuse the investigation's authorized index. An unavailable document must
    // never discard a successful independent verification.
    let timeout: ReturnType<typeof setTimeout> | undefined
    const pages = await Promise.race([
      indexed(key).catch(() => []),
      new Promise<Leaf[]>((resolve) => {
        timeout = setTimeout(() => resolve([]), remaining)
      }),
    ]).finally(() => clearTimeout(timeout))
    if (pages.length !== doc.pages) partial = true
    let trade: ReturnType<typeof section> = section(doc.title)
    let carry = 0
    for (const { page, text, ocr } of pages) {
      if (signal.aborted || performance.now() > deadline || sources.length >= 12) {
        partial = true
        break
      }
      if (!text.trim() || ocr || text.length >= 64000) {
        partial = true
        continue
      }
      const body = clean(text)
      const found = clause(body)
      const next = carry === page ? continuation(text) : undefined
      let offset = 0
      let local = trade
      for (const line of text.split('\n')) {
        const nextSection = section(line)
        if (nextSection !== undefined) trade = nextSection
        if (offset <= (found?.offset ?? 0)) local = trade
        offset += clean(line).length + (line.trim() ? 1 : 0)
      }
      if (!next && (!found || (local && !local[1].test(context)))) continue
      const criterion = next
        ? 'Orden documental (continuación)'
        : local
          ? 'Regla de ' + local[0]
          : found?.list
            ? 'Orden documental'
            : 'Regla ante discrepancias'
      sources.push({
        docId: doc.id,
        code: doc.code,
        rev: doc.rev,
        page,
        kind: 'used',
        precedence: true,
        criterion,
        note: next ?? found!.note,
      })
      carry = (found?.list && /[:•]| - /.test(found.note)) || next ? page + 1 : 0
    }
  }
  return { sources, partial }
}
