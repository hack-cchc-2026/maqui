import type { Source } from '../lib/types'
import { fold } from './topics'
import type { Original } from './verification'

// The same literal may be a nominal value on one sheet and a bound on another.
// Check local wording, never borrow the operator from a neighbouring document.
const quantity = /(?<![\d.,])\d+(?:[.,]\d+)?\s*(?:%|(?:mm|cm|m|mpa|kg|kpa|lb)\b)/g
const operators = [
  ['máximo', /(?:\b(?:maximo|maxima|max\.?|hasta|a lo mas|como mucho|no (?:mayor|superior) (?:de|a))|≤|<=)/],
  ['mínimo', /(?:\b(?:minimo|minima|min\.?|al menos|no (?:menor|inferior) (?:de|a))|≥|>=)/],
  ['tolerancia', /(?:±|\+\/-)/],
] as const
function mentions(text: string, code: string) {
  const escaped = fold(code).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp('(?:^|[^a-z0-9])' + escaped + '(?![a-z0-9])').test(fold(text))
}
function quantities(text: string) {
  const s = fold(text)
  return Array.from(s.matchAll(quantity), (m) => {
    const left = s
      .slice(Math.max(0, m.index - 42), m.index)
      .split('\n')
      .at(-1)!
    const right = s.slice(m.index + m[0].length, m.index + m[0].length + 24).split('\n')[0]
    const op = operators.find(
      ([, re]) =>
        new RegExp(re.source + '(?: de| del| permitido| admisible| igual a| un| una|:|\\s)*$').test(left) ||
        new RegExp('^\\s*(?:como |de )?' + re.source + '(?![a-z])').test(right),
    )?.[0]
    return {
      literal: m[0]
        .replace(/\s/g, '')
        .replace(',', '.')
        .replace(/(\.\d*?)0+(?=\D)/, '$1')
        .replace(/\.(?=\D)/, ''),
      op,
    }
  })
}
export function checkBounds(sources: Source[], originals: Original[], prose: string) {
  const readings = sources.map((s, i) => {
    const o = originals[i]
    const native = [o?.native, ...(o?.labels ?? []).map((r) => r.text)].filter(Boolean).join('\n')
    return { s, observed: quantities(native), claims: quantities([s.note, s.value, s.criterion].join('\n')) }
  })
  function unsupported(i: number, lit: string, op: string) {
    const row = readings[i]
    const candidates = row.observed.filter((r) => r.literal === lit)
    if (candidates.length && !candidates.some((r) => r.op === op))
      return (
        'En ' +
        row.s.code +
        ' pág. ' +
        row.s.page +
        ' se lee ' +
        lit +
        ' sin respaldo para «' +
        op +
        '». Conserva la notación literal y distingue lo indicado por cada fuente. No compartas límites entre ellas.'
      )
  }
  for (const [i, row] of readings.entries())
    for (const { literal, op } of row.claims)
      if (op) {
        const error = unsupported(i, literal, op)
        if (error) return error
      }
  for (const sentence of fold(prose).split(/(?:[.!?]\s+|[;\n])/)) {
    const collective = /\b(?:amb[ao]s|las dos|los dos|coinciden|en comun)\b/.test(sentence)
    const named = readings.filter((r) => mentions(sentence, r.s.code))
    if (!collective && named.length !== 1) continue
    for (const { literal, op } of quantities(sentence))
      if (op) {
        for (const [i, row] of readings.entries()) {
          if (!collective && named[0] !== row) continue
          const error = unsupported(i, literal, op)
          if (error) return error
        }
      }
  }
}

// Add references before independent review. Section numbers must also occur
// on the cited page. Never use consulted or discarded alternatives.
export function citeQuestion(question: string, used: Source[], originals: Original[]) {
  if (!used.length || !question.endsWith('?')) return question
  const refs = used
    .map((s, i) => {
      const section = (s.note + ' ' + (s.criterion ?? '')).match(
        /\b(?:partida|numeral|secci[oó]n|apartado)\s+(\d+(?:\.\d+){1,6})\b/i,
      )?.[1]
      const printed = section && originals[i]?.native.match(/\b\d+(?:\.\d+){1,6}\b/g)?.includes(section)
      const code = s.code.replace(/[¿?\r\n]/g, ' ').trim()
      if (!code || code.length > 55) return ''
      const cited = mentions(question, code)
      if (cited && used.filter((u) => u.code === s.code).length === 1) {
        if (printed && !question.includes(section))
          return 'partida ' + section + ' de ' + code + ', pág. ' + s.page
        return ''
      }
      return code + ', pág. ' + s.page + (printed && !question.includes(section) ? ' § ' + section : '')
    })
    .filter(Boolean)
  if (!refs.length) return question
  const label = new Intl.ListFormat('es-CL').format([...new Set(refs)])
  const expanded = question.slice(0, -1) + ' (' + label + ')?'
  return expanded.length <= 900 ? expanded : question
}
