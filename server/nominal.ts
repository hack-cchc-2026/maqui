import { scalar } from './geometry'
import { fold } from './topics'

type Attribute = { propiedad: string; primera: string; segunda: string }

const kinds = {
  espesor: /\b(?:espesor(?:es)?|grosor(?:es)?)\b/,
  diametro: /\bdiametros?\b|[ø⌀]/,
  material: /\b(?:material(?:es)?|materialidad)\b/,
  grado: /\b(?:grado|resistencia)\b/,
  codigo: /\b(?:codigos?|codificacion|referencia comercial)\b/,
  ancho: /\banchos?\b/,
  alto: /\b(?:altos?|alturas?)\b/,
}
type Kind = keyof typeof kinds
const dimensions = new Set<Kind>(['espesor', 'diametro', 'ancho', 'alto'])
const categories = (s: string) => (Object.keys(kinds) as Kind[]).filter((k) => kinds[k].test(fold(s)))
// Only propose the combined operation for one unambiguous product property.
// The tool can still request explicit attributes if the views are more complex.
export function simpleProperty(observation: string) {
  const kinds = categories(observation)
  if (
    kinds.length !== 1 ||
    /\b(?:perfil|capas|composicion|longitud|pendiente|separacion|tolerancia|minim[oa]|maxim[oa]|ejes?|cotas?|tramos?)s?\b/.test(
      fold(observation).replace(/\bpartida pendiente de (?:revisar|revision)\b/g, 'partida'),
    )
  )
    return
  const kind = kinds[0]
  if (
    kind === 'diametro' &&
    !/\b(?:interior(?:es)?|exterior(?:es)?|intern[oa]s?|extern[oa]s?|dn|nominal(?:es)?|reduccion(?:es)?|rangos?|al menos|hasta|aprox(?:imad[oa])?)\b|[±<>≤≥]/.test(
      fold(observation),
    )
  )
    return kind
  if (kind === 'codigo' || kind === 'espesor') return kind
}

export function literalProperty(kind: 'codigo' | 'espesor' | 'diametro', value: string | null) {
  if (!value) return
  const text = value.trim()
  if (kind === 'diametro') {
    const measure = text.replace(/^[ø⌀φ]\s*/i, '')
    return /^\d+(?:[.,]\d+)?\s*(?:mm|cm|m)$/i.test(measure) && parseFloat(measure.replace(',', '.')) > 0
      ? measure
      : undefined
  }
  const exact = kind === 'codigo' ? /^(?=.*\d)[\w./-]{1,32}$/ : /^\d+(?:[.,]\d+)?\s*(?:mm|cm|m)$/i
  return exact.test(text) ? text : undefined
}
const missing =
  /^(?:[-—–?]|n\/?a|s\/?i|no (?:se )?(?:indica|indicado|consta|especifica|especificado|aplica|visible|legible)|sin (?:datos?|informacion|indicar)|ilegible)\.?$/

export function sameProperty(left: string, right: string) {
  const normalize = (value: string) =>
    fold(value.trim())
      .replace(/(\d),(?=\d)/g, '$1.')
      .replace(/\b(g)\s*[-–]\s*(?=\d)/g, '$1')
      .replace(/[×✕]/g, 'x')
      .replace(/\s*([/])\s*/g, '$1')
      .replace(/(\d)\s*x\s*(?=\d)/g, '$1x')
      .replace(/(\d)\s+(?=mm\b|cm\b|m\b|%|lb\b)/g, '$1')
      .replace(/(\d)\.0+(?=x|mm\b|cm\b|m\b|$)/g, '$1')
      .replace(/\s+/g, ' ')
  return !!left.trim() && normalize(left) === normalize(right)
}

// Normalización léxica sin elegir unidades ni perder calificadores.
export function metricText(raw: string) {
  return fold(raw)
    .replace(/(?<=\d)\s*\(\s*(mm|cm|m|mts?|(?:mili|centi)?metros?)\s*\)/g, ' $1')
    .replace(/(?<=\d)\s*milimetros?\b/g, ' mm')
    .replace(/(?<=\d)\s*centimetros?\b/g, ' cm')
    .replace(/(?<=\d)\s*(?:metros?|mts?)\b\.?/g, ' m')
}

// Only compare isolated lengths. Qualifiers, grades, extra numbers and material
// specifications must not disappear when converting the unit.
function length(raw: string) {
  const text = metricText(raw.trim())
  const match = text.match(/\d+(?:[.,]\d+)?\s*(?:mm|cm|m|micras?|pulgadas?|pulg|in)\b/g)
  if (match?.length !== 1) return
  const rest = text
    .replace(match[0], ' ')
    .replace(
      /\b(?:de|del|placas?|planchas?|tableros?|espesor|grosor|diametro|ancho|alto|altura|e)\b|[\s:ø⌀=]/g,
      '',
    )
  if (
    /[^a-z]/.test(rest) ||
    /max|min|hasta|desde|menos|mas|aprox|tolerancia|nominal|libre|interior|exterior/.test(rest)
  )
    return
  try {
    return { value: scalar(match[0]), rest }
  } catch {
    return
  }
}
function compatible(a: string, b: string) {
  return a === b || ((!a || !b) && /^(?:osb|mdf|yesocarton|terciado|contrachapado|polietileno)$/.test(a || b))
}
export function matchingScalar(left: string, right: string) {
  const a = length(left),
    b = length(right)
  return !!a && !!b && a.value === b.value && compatible(a.rest, b.rest)
}
function product(value: string) {
  return fold(value)
    .trim()
    .replace(/^(?:placas?|planchas?|tableros?)\s+(?:de\s+)?/, '')
    .replace(/\s+/g, ' ')
}
function classify(r: Attribute, kind?: Kind) {
  const a = fold(r.primera.trim()),
    b = fold(r.segunda.trim())
  if (!a || !b || missing.test(a) || missing.test(b)) return 'incompleto'
  if (kind === 'codigo') {
    // Product identifiers are not fractions or lengths. Keep zeros and punctuation.
    const code = (s: string) => s.replace(/\s*\/\s*/g, '/')
    return code(a) === code(b) ? 'igual' : 'distinto'
  }
  if (kind && dimensions.has(kind)) {
    if ([a, b].some((t) => /^\d+(?:[.,]\d+)?$/.test(t))) return 'incompleto'
    if ([a, b].some((t) => categories(t).some((k) => dimensions.has(k) && k !== kind))) return 'revisar'
    if (sameProperty(a, b)) return 'igual'
    const one = length(a),
      two = length(b)
    if (!one || !two || !compatible(one.rest, two.rest)) return 'revisar'
    return one.value === two.value ? 'equivalente' : 'distinto'
  }
  if (sameProperty(a, b)) return 'igual'
  if (kind === 'material' && product(a) && product(a) === product(b)) return 'equivalente'
  if (kind === 'grado' && [a, b].every((x) => /^g\s*[-–]?\s*\d+$/.test(x))) return 'distinto'
  return 'revisar'
}
export function compareNominal(attributes: Attribute[], observation: string) {
  const requested = categories(observation)
  const detalle = attributes.map((r) => {
    const tags = categories(r.propiedad)
    const kind = tags.length === 1 ? tags[0] : undefined
    const estado = classify(r, kind)
    return { ...r, estado, mismaNotacion: estado === 'igual', kind }
  })
  // Only scope out a contextual attribute when the explicitly requested
  // property is present on both sides. Preserve the full input for the reviewer.
  const only =
    requested.length === 1 &&
    dimensions.has(requested[0]) &&
    !/\b(?:otras?|demas|todos?|tambien|complet[ao]|en general|composicion|secuencia|orden|capas|tipo|calidad|formato|perfil|posicion|ubicacion|disposicion|soporte|localizacion)\b/.test(
      fold(observation).replace(/\botro (?:espesor|grosor)\b/g, ''),
    ) &&
    detalle.some((d) => d.kind === requested[0] && d.estado !== 'incompleto')
  function opposed(a: string, b: string) {
    const reference = (s: string, where: string) =>
      fold(s).match(new RegExp('\\b(?:' + where + ')\\s+(?:de )?(?:el |la |los |las |del )?([a-z]+)'))?.[1]
    const above = reference(a, 'sobre|encima')
    return !!above && above === reference(b, 'bajo|debajo')
  }
  const primary = detalle.filter(
    (d) =>
      !only ||
      d.kind !== undefined ||
      !/\b(?:posicion|ubicacion|disposicion|orden|capa|secuencia|soporte|localizacion)\b/.test(
        fold(d.propiedad),
      ) ||
      /\d/.test(d.primera + d.segunda) ||
      opposed(d.primera, d.segunda) ||
      opposed(d.segunda, d.primera),
  )
  const agrees = (d: (typeof detalle)[number]) => d.estado === 'igual' || d.estado === 'equivalente'
  const omitted = requested.filter(
    (k) => dimensions.has(k) && !attributes.some((a) => categories(a.propiedad).includes(k)),
  )
  const changed = primary.filter((d) => !agrees(d))
  return {
    detalle: detalle.map((d) => ({ ...d, alcance: primary.includes(d) ? 'consulta' : 'contexto' })),
    coinciden: primary.filter(agrees).map((d) => d.propiedad),
    contrastar: [...changed.map((d) => d.propiedad), ...omitted],
    allMatch: primary.length > 0 && !changed.length && !omitted.length,
    conflict: primary.some((d) => d.estado === 'distinto'),
    incomplete: !!omitted.length || primary.some((d) => d.estado === 'incompleto'),
  }
}
