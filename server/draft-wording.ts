import { fold } from './topics'
import { matchingScalar, type compareNominal } from './nominal'

type Contrast = ReturnType<typeof compareNominal>
// Only recover a clearly stated impact with the same activity and status.
// Never copy the professional's sentence, extend a stoppage or infer its cause.
export function retainImpact(text: string, summary: string) {
  const current = fold(summary)
  const extra = new Set<string>()
  for (const sentence of text.split(/(?<=[.!])\s+|\n+/)) {
    const s = fold(sentence.trim()).replace(/[.!]+$/, '')
    const match =
      /^(?:(?:tengo|tenemos|deje|dejamos|se dejo) )?(?:(detenid[oa]|paralizad[oa]|suspendid[oa]|en pausa|en espera) )?(el|la) (pedido|fabricacion|montaje|instalacion|partida|compra|despacho|vaciado|hormigonado|corte|ejecucion|produccion|faena)(?: (?:(?:esta|quedo|sigue) )?(detenid[oa]|paralizad[oa]|suspendid[oa]|en pausa|en espera))?$/.exec(
        s,
      )
    if (!match || Boolean(match[1]) === Boolean(match[4])) continue
    const [, before, article, activity, after] = match
    if (current.includes(activity) || extra.size >= 2) continue
    const name = activity.replace(/cion$/, 'ción')
    extra.add('Se informó que ' + article + ' ' + name + ' quedó ' + (before || after) + '.')
  }
  return [summary, ...extra].filter(Boolean).join('\n')
}

// A common thickness can stay in the evidence table. Only remove an
// independent, explicitly labelled clause, never part of a profile or code.
export function conciseQuestion(question: string, contrast: Contrast) {
  if (!contrast.contrastar.length) return question
  const shared = contrast.detalle.filter(
    (d) => d.kind === 'espesor' && ['igual', 'equivalente'].includes(d.estado),
  )
  if (shared.length !== 1) return question
  const common = shared[0]
  if (!matchingScalar(common.primera, common.segunda)) return question
  const clause =
    /(?:,?\s+(?:y|con)\s+|,\s*)(?:(?:un\s+)?espesor(?:\s+de|\s*[:=])?\s*(\d+(?:[.,]\d+)?\s*(?:mm|cm|m))|(\d+(?:[.,]\d+)?\s*(?:mm|cm|m))\s+de\s+espesor)(?=\s*(?:[?,()]|y\b|o\b|según\b|en\b|para\b))/gi
  const trimmed = question.replace(clause, (full, prefix, suffix) =>
    matchingScalar(common.primera, prefix ?? suffix) ? '' : full,
  )
  return trimmed.includes('¿') && trimmed.length >= 20 ? trimmed : question
}
