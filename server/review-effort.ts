import type { Doc, ReasoningEffort, Source } from '../lib/types'
import type { Original } from './verification'
import { type compareNominal, matchingScalar, metricText, sameProperty } from './nominal'
import { heightLabels, heightValue, requiresHeight } from './vertical'
import { fold } from './topics'

type Contrast = ReturnType<typeof compareNominal>
type Reading = { source: Source; original: Original; doc: Doc }
const qualified =
  /\b(?:maxim[oa]s?|minim[oa]s?|al menos|a lo mas|no menor|no mayor|tolerancias?|condicional|segun el sector|excepto|salvo|aproximad[ao]|ilegible|borros[ao]|ambigu[ao]|inciert[ao]|contradictori[ao]|no se distingue|sin escala)\b|[≤≥]|[<>]=|±\s*(?!0(?:[.,]0+)?(?![\d.,]))\d/
const complex =
  /\b(?:normas?|normativ[ao]s?|reglamentos?|decretos?|articulos?|oguc|lguc|ric|nch\s*\d*|bases|juridic[ao]|pendientes? (?:de \d|longitudinal|transversal)|sumas?|acumulad[ao]s?|antepechos?|empotramiento|desnivel(?:es)?|cotas? parcial(?:es)?|tramos?|cadenas?|ejes?|caras? (?:interior|exterior)(?:es)?|altura de fabricacion)\b/

function normalized(text: string) {
  return metricText(text)
    .replace(/(\d),(?=\d)/g, '$1.')
    .replace(/(\d)\s+(?=(?:mm|cm|m)\b)/g, '$1')
    .replace(/(\d+\.\d*?)0+(?=(?:mm|cm|m)\b)/g, '$1')
    .replace(/\.(?=(?:mm|cm|m)\b)/g, '')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\bg[- ]+(?=\d)/g, 'g')
    .replace(/\s+/g, ' ')
    .trim()
}

// Literal support is only an eligibility check. It cannot declare a finding verified.
function printed(text: string, value: string) {
  const needle = normalized(value)
  if (!needle) return false
  const haystack = normalized(text)
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp('(?<![a-z0-9./])' + escaped + '(?![a-z0-9/]|[.]\\d)', 'g')
  let seen = false
  for (const match of haystack.matchAll(pattern)) {
    const i = match.index
    if (qualified.test(haystack.slice(Math.max(0, i - 30), i + needle.length + 18))) return false
    seen = true
  }
  return seen
}

// Default to high. Only two independently sourced, already validated readings
// of a single nominal attribute may use medium. No decision from the model can
// set the effort, and the verifier receives the same images, checks and schema.
export function reviewEffort(
  contrast: Contrast,
  readings: Reading[],
  observation: string,
  proposal: string,
): ReasoningEffort {
  const row = contrast.detalle[0]
  if (
    readings.length !== 2 ||
    readings[0].doc.id === readings[1].doc.id ||
    contrast.incomplete ||
    contrast.detalle.length !== 1 ||
    !row.kind ||
    row.estado === 'incompleto' ||
    (row.estado === 'revisar' && row.kind !== 'material')
  )
    return 'high'
  const scope = fold(
    [
      observation,
      proposal,
      row.propiedad,
      ...readings.flatMap(({ source }) => [source.note, source.criterion, source.value]),
    ].join(' '),
  )
  if (qualified.test(scope) || complex.test(scope)) return 'high'
  if (
    row.kind === 'diametro' &&
    (/\b(?:wc|lavamanos|artefactos?|rotulos?|flechas?|identifica\w*|ramal(?:es)?)\b/.test(scope) ||
      readings.some(({ original }) => original.proof || original.anchors?.some((a) => a.layered)))
  )
    return 'high'
  const height = row.kind === 'alto'
  if (height && (!requiresHeight(observation) || readings.filter((r) => r.original.drawing).length !== 1))
    return 'high'
  for (const [i, { source, original, doc }] of readings.entries()) {
    const value = (i === 0 ? row.primera : row.segunda).trim()
    if (
      !source.value ||
      source.kind !== 'used' ||
      doc.id !== source.docId ||
      doc.code !== source.code ||
      !doc.current ||
      doc.rev !== source.rev ||
      !original.images.length ||
      !/^(plano|especificaciones tecnicas?)$/.test(fold(doc.type)) ||
      !(sameProperty(value, source.value) || matchingScalar(value, source.value))
    )
      return 'high'
    const labels = original.labels ?? []
    if (original.drawing && (!original.detail || !labels.length)) return 'high'
    if (height && original.drawing) {
      // The validated datum and a unique vertical label must both be available.
      if (!heightValue(value) || heightLabels(labels).length !== 1) return 'high'
      continue
    }
    const text = original.drawing ? labels.map((r) => r.text).join(' ') : original.native
    if (!printed(text, value)) return 'high'
    switch (row.kind) {
      case 'alto':
      case 'espesor':
      case 'diametro':
        if (!heightValue(value)) return 'high'
        break
      case 'grado':
        if (!/^g[- ]?\d{1,3}$/i.test(value)) return 'high'
        break
      case 'codigo':
        if (!/^[\w./ -]{1,32}$/.test(value) || !/\d/.test(value)) return 'high'
        break
      case 'material':
        if (!/^[\p{L}][\p{L}\d-]*(?: [\p{L}\d-]+){0,3}$/u.test(value) || /\b(?:y|o|sin|con)\b/i.test(value))
          return 'high'
        break
      default:
        return 'high'
    }
  }
  return 'medium'
}
