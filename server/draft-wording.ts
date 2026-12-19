import { fold } from './topics'
import { matchingScalar, type compareNominal } from './nominal'

type Contrast = ReturnType<typeof compareNominal>
const status =
  /\b(?:detenid[oa]s?|paralizad[oa]s?|suspendid[oa]s?|en pausa|en espera|en suspenso|pendiente[s]? (?:de|por)|detuve|detuvo|paralice|paralizo|suspendi|suspendio|no (?:puedo|podemos|se puede) (?:liberar|iniciar|continuar))\b/
const activities =
  /\b(?:pedidos?|fabricacion|montaje|instalacion|partida|avance|compra|despacho|vaciado|hormigonado|corte|ejecucion|produccion|faena|trabajos?)\b/g

// Keep the actual statement (including actor, tense and negation). Avoid
// guessing the extent of a stoppage from a generic discrepancy.
export function retainImpact(text: string, summary: string) {
  const current = fold(summary)
  const extra: string[] = []
  for (const sentence of text.split(/(?<=[.!])\s+|\n+/)) {
    const line = sentence.trim()
    if (!line || line.length > 220 || /[¿?]/.test(line)) continue
    const s = fold(line)
    if (
      !status.test(s) ||
      /\b(?:podria|quedaria|estaria|si|riesgo de|evitar|no (?:esta|quedo|hemos|se ha))\b/.test(s)
    )
      continue
    const nouns = s.match(activities)
    if (!nouns || (status.test(current) && nouns.some((n) => current.includes(n)))) continue
    if (!current.includes(s) && !extra.includes(line)) extra.push(line)
    if (extra.length === 2) break
  }
  return extra.length
    ? summary + '\nSegún el relato de terreno, «' + extra.join(' ').replace(/\.$/, '') + '».'
    : summary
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
