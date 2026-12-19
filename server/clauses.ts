import { scalar } from './geometry'
import { fold } from './topics'

// The index locates likely sections. Only a page opened from the authorized
// revision can contribute a contrast and the independent reader still sees it.
export function internalQuery(observation: string) {
  const t = fold(observation)
  return (
    /\b(?:titulos?|encabezados?|rotulos?|epigrafes?|enunciados?)\b/.test(t) &&
    /\b(?:cuerpo|texto|descripcion|parrafo|redaccion|desarrollo|interior)\b/.test(t) &&
    !/\b(?:planos?|laminas?|historial|emitidas?)\b/.test(t)
  )
}

const properties = /\b(espesor|grosor|altura|ancho|diametro|longitud|largo|profundidad)\b/g
const property = (s: string) => (s === 'grosor' ? 'espesor' : s === 'largo' ? 'longitud' : s)
const lengthPattern = /(?<![\d.,])\d{1,6}(?:[.,]\d{1,6})?\s*(?:mm|cm|m)\b/g
function lengthValue(text: string) {
  try {
    return scalar(text)
  } catch {
    return undefined
  }
}
function measurements(text: string) {
  return Array.from(fold(text).matchAll(lengthPattern), (m) => lengthValue(m[0])).filter(
    (v) => v !== undefined,
  )
}

function readings(text: string) {
  const normalized = fold(text)
  return Array.from(normalized.matchAll(properties)).flatMap((m) => {
    const after = normalized.slice(m.index + m[0].length, m.index + m[0].length + 64)
    const value = after.match(
      /^\s*(?:(minim[oa]|maxim[oa]|nominal|al menos|hasta)\s*)?(?:de\s+|[:=]\s*)?(\d{1,6}(?:[.,]\d{1,6})?\s*(?:mm|cm|m))\b/,
    )
    if (!value) return []
    const nm = lengthValue(value[2])
    if (!nm) return []
    const op = value[1] ?? ''
    return [{ kind: property(m[1]), literal: value[2], op, nm }]
  })
}

export type Clause = {
  section: string
  heading: string
  body: string
  titleValue: ReturnType<typeof readings>[number]
  bodyValue: ReturnType<typeof readings>[number]
}

export function clausePairs(observation: string, layout: string): Clause[] {
  if (!internalQuery(observation)) return []
  const t = fold(observation)
  const kinds = new Set(Array.from(t.matchAll(properties), (m) => property(m[1])))
  const specified = new Set(t.match(/\b\d+(?:\.\d+){2,}\b/g))
  const values = new Set(measurements(t))
  const lines = layout.split(/\r?\n/).map((s) => s.trim())
  const section = /^(\d+(?:\.\d+){1,7})[.)]?\s+(\S.*)$/
  const pairs: Clause[] = []
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(section)
    if (!match || (specified.size && !specified.has(match[1])) || /\.{3,}/.test(lines[i])) continue
    const head = readings(match[2]).filter((r) => !kinds.size || kinds.has(r.kind))
    if (head.length !== 1) continue
    const titleValue = head[0]
    const words = fold(match[2]).match(/[a-z]{4,}/g) ?? []
    if (!specified.size && !words.some((w) => !propertiesWord(w) && new RegExp('\\b' + w + 's?\\b').test(t)))
      continue
    const paragraph = []
    for (let j = i + 1; j < lines.length && j <= i + 18; j++) {
      if (section.test(lines[j]) || (!lines[j] && paragraph.length)) break
      if (lines[j]) paragraph.push(lines[j])
    }
    const body = paragraph.join(' ').slice(0, 1100)
    const matches = readings(body).filter((v) => v.kind === titleValue.kind)
    if (matches.length !== 1) continue
    const bodyValue = matches[0]
    if (values.size >= 2 && (!values.has(titleValue.nm) || !values.has(bodyValue.nm))) continue
    pairs.push({ section: match[1], heading: match[2].slice(0, 220), body, titleValue, bodyValue })
  }
  return pairs.slice(0, 6)
}

function propertiesWord(word: string) {
  return /^(?:espesor|grosor|altura|ancho|diametro|longitud|largo|profundidad|minimo|maximo|nominal|para|segun)$/.test(
    word,
  )
}

export function clauseHints(pairs: Clause[]) {
  return pairs.map(({ section, heading, body }) => ({ partida: section, titulo: heading, cuerpo: body }))
}

// Only allow a same-key comparison if both operands can be traced to distinct
// fragments of the same numbered clause, in that order. Do not count a crop
// and its parent as two independent sources.
export function supportsClause(pairs: Clause[], name: string, left: string, right: string) {
  const a = measurements(left)
  const b = measurements(right)
  const kinds = Array.from(fold(name).matchAll(properties), (m) => property(m[1]))
  return (
    a.length === 1 &&
    b.length === 1 &&
    pairs.some(
      ({ titleValue, bodyValue }) =>
        kinds.includes(titleValue.kind) && titleValue.nm === a[0] && bodyValue.nm === b[0],
    )
  )
}

export function checkClauses(pairs: Clause[], question: string, summary: string, outcome: 'new' | 'clear') {
  const sections = new Set((summary + ' ' + question).match(/\b\d+(?:\.\d+){1,7}\b/g))
  const relevant = pairs.filter(({ section }) => sections.has(section))
  if (!relevant.length) return 'Identifica la partida del encabezado y su cuerpo por el número impreso.'
  for (const { titleValue: a, bodyValue: b, body } of relevant) {
    const condition = fold(body).match(/^(?:en|para|solo en|cuando) (?:los |las |el |la )?([a-z]{4,})\b/)
    if (
      condition &&
      /^(?:accesos?|zonas?|sectores?|tramos?|cruces?|encuentros?|pasos?|cargas?|areas?|recintos?)$/.test(
        condition[1],
      ) &&
      !fold(question).includes(condition[1].replace(/s$/, ''))
    )
      return 'Precisa en la pregunta dónde aplica el requisito. Comprueba el inicio del párrafo y evita generalizarlo a toda la obra.'
    if (a.nm === b.nm) continue
    if (outcome === 'clear')
      return 'Los valores de título y cuerpo difieren. Distingue su alcance antes de concluir.'
    for (const text of [summary, question]) {
      const known = measurements(text)
      if (!known.includes(a.nm) || !known.includes(b.nm))
        return 'Incluye ambos valores con unidad en el resumen y la consulta, diferenciando título y cuerpo.'
      for (const value of [a, b]) {
        if (!value.op) continue
        const min = /minim|al menos/.test(value.op)
        const max = /maxim|hasta/.test(value.op)
        const bound = min ? /\b(?:minim[oa]|al menos)\b/ : max ? /\b(?:maxim[oa]|hasta)\b/ : /\bnominal\b/
        const s = fold(text)
        if (
          !Array.from(s.matchAll(lengthPattern)).some(
            (m) =>
              lengthValue(m[0]) === value.nm &&
              bound.test(
                s
                  .slice(Math.max(0, m.index - 25), m.index)
                  .split(/[,;\n]/)
                  .at(-1)! +
                  ' ' +
                  s.slice(m.index + m[0].length, m.index + m[0].length + 18).split(/[,;\n]/)[0],
              ),
          )
        )
          return (
            'Conserva el calificador «' + value.op + '» junto a ' + value.literal + ' en resumen y pregunta.'
          )
      }
    }
  }
}

// For parallel items with an identical conditional requirement, assemble the
// shared question from the printed clauses. Never apply a condition across
// different paragraphs, or decide which instruction takes precedence.
export function jointClauseDraft(pairs: Clause[], observation: string, evidence: string) {
  if (pairs.length < 2 || pairs.length > 4) return
  const { body, titleValue: a, bodyValue: b } = pairs[0]
  if (a.op || a.kind !== 'espesor' || !/^minim[oa]$/.test(b.op) || a.nm >= b.nm) return
  const notes = new Set(evidence.match(/\b\d+(?:\.\d+){1,7}\b/g))
  const words = new Map((observation.toLowerCase().match(/[\p{L}]{4,}/gu) ?? []).map((w) => [fold(w), w]))
  const labels: string[] = []
  for (const item of pairs) {
    const noun = item.heading.match(/^([\p{L}]{4,32})\b/u)?.[1]
    if (
      !noun ||
      !words.has(fold(noun)) ||
      !notes.has(item.section) ||
      item.body !== body ||
      item.titleValue.kind !== a.kind ||
      item.titleValue.op ||
      item.titleValue.nm !== a.nm
    )
      return
    labels.push(words.get(fold(noun)) + ' (' + item.section + ')')
  }
  if (new Set(labels).size !== labels.length) return
  const where = body.match(
    /^(En (?:los|las|el|la) [^;¿?!]{5,425}?),\s+se (?:consulta|exige|requiere|considera|especifica)\b/i,
  )?.[1]
  if (!where) return
  const sectors = where.replace(/\s*\(m[ií]nimo [^()]{1,65}\)/gi, '').trim()
  if (!/^([\p{L} ,\-]+)$/u.test(sectors)) return
  const list = new Intl.ListFormat('es-CL').format(labels)
  const display = (v: string) => v.replace(/(\d)\s*(mm|cm|m)$/, '$1 $2')
  const heading = display(a.literal),
    minimum = display(b.literal)
  const summary =
    'Los títulos de las partidas de ' +
    list +
    ' indican un espesor de ' +
    heading +
    '. ' +
    sectors +
    ', el texto establece un espesor mínimo de ' +
    minimum +
    '. Falta definir el alcance de cada indicación.'
  const question =
    '¿Qué espesor corresponde a las partidas de ' +
    list +
    ' ' +
    sectors[0].toLowerCase() +
    sectors.slice(1) +
    ', considerando el espesor de ' +
    heading +
    ' de los títulos y el mínimo de ' +
    minimum +
    ' del texto?'
  return { summary, question }
}
