import type { Rect, Source } from '../lib/types'
import type { Label } from './regions'
import type { Original } from './verification'
import { scalar } from './geometry'
import { metricText } from './nominal'
import { fold } from './topics'

// Heights above a support or ground plane. Opening schedules, sills, and chains
// have their own parser and can legitimately print both dimensions horizontally.
const families = [
  [
    /\b(?:rejas?|cierros?|cierres?|cerramientos?|cercos?|vallas?)\b/,
    /\b(?:malla|reja|cierro|cerco|valla|poste|cerramiento)\b/,
  ],
  [
    /\b(?:barandas?|pasamanos?|barandillas?|guardacuerpos?)\b/,
    /\b(?:baranda|pasamanos?|barandilla|guardacuerpo)\b/,
  ],
  [/\b(?:muros?|muretes?|antepechos? de hormigon)\b/, /\b(?:muro|murete|albanileria|bloque)\b/],
  [/\b(?:postes?|pilares?|columnas?)\b/, /\b(?:poste|pilar|columna)\b/],
]
function family(query: string) {
  const t = fold(query)
  if (
    !/\b(?:alturas?|altos?|cotas? vertical(?:es)?)\b/.test(t) ||
    /\b(?:ventanas?|puertas?|porton(?:es)?|vanos?|antepechos? de ventana)\b/.test(t)
  )
    return
  return families.find(([mention]) => mention.test(t))?.[1]
}
export const requiresHeight = (query: string) => !!family(query)

const datum =
  /^(?:n\s*\.?\s*(?:t\s*\.?\s*n|p\s*\.?\s*t)\.?|nivel (?:de )?(?:piso terminado|terreno natural)|terreno natural)(?:$|\s|[+±-])/
// Incluir también cifras ambiguas en el conteo. No elegir la otra por descarte.
const numericLabel = (text: string) => /^\s*\d/.test(text) && single.test(metricText(text).trim())
const mid = (label: Label) => (label.uprightBox ? label.uprightBox[1] + label.uprightBox[3] / 2 : label.y)

// This only locates an image candidate. The label position is NOT an endpoint,
// and projected distances and scale are never used to infer a dimension.
function verticalCandidates(rows: Label[]) {
  const levels = rows.filter((r) => datum.test(fold(r.text).trim()))
  // Crowded sheets need a narrower detail. Avoid a Cartesian product on dense PDFs.
  if (!levels.length || levels.length > 30) return []
  const values = rows.filter((r) => r.vertical && numericLabel(r.text))
  const candidates: { level: Label; label: Label }[] = []
  for (const level of levels) {
    const x = level.x + (level.w ?? 0) / 2
    for (const label of values) {
      if (Math.abs(label.x - x) >= 0.045) continue
      const above = level.y - mid(label)
      if (above > 0.014 && above < 0.205) candidates.push({ level, label })
      if (candidates.length > 24) return []
    }
  }
  return candidates
}

export function sectionFocus(rows: Label[], query: string, stampX = 1): Rect | undefined {
  const object = family(query)
  if (!object) return
  const parts = rows.filter((r) => object.test(fold(r.text)))
  if (!parts.length) return
  // Reject ties instead of choosing the numeral that matches the user's report.
  const candidates = verticalCandidates(rows).filter(({ level, label }) =>
    parts.some(
      (r) =>
        Math.abs(r.x - label.x) < 0.095 && r.y < level.y + 0.02 && r.y > 2 * mid(label) - level.y - 0.045,
    ),
  )
  if (candidates.length !== 1) return
  const { label, level } = candidates[0]
  const x = Math.max(0, Math.min(level.x, label.x) - 0.053)
  const y = Math.max(0, 2 * mid(label) - level.y - 0.064)
  const right = Math.min(stampX, Math.max(level.x, label.x) + 0.115)
  if (right - label.x < 0.04) return
  return [x, y, right - x, Math.min(1, level.y + 0.092) - y]
}
// Never highlight the first occurrence of a number that may also appear as
// panel width. An ambiguous location is left unmarked even after visual review.
export function heightLabels(rows: Label[]) {
  const candidates = verticalCandidates(rows)
  return candidates.length === 1 ? [candidates[0].label] : []
}

export function heightGuide(query: string, rows: Label[]) {
  if (!requiresHeight(query) || !rows.length) return
  return {
    control:
      'Comprueba en el CORTE o ELEVACIÓN del recorte la línea de cota vertical desde terreno o apoyo al borde superior. Cita esa vista y ambos extremos en la nota. No atribuyas altura a un tramo en planta ni a una separación de postes. No agregues la fundación. Usa el número de detalle solo si está impreso dentro del propio recorte. El ángulo del texto no prueba la dirección de la cota. Si los extremos no son visibles amplía el corte.',
    rotulosVerticalesSobreNivel: verticalCandidates(rows)
      .slice(0, 5)
      .map(({ label, level }) => ({ rotulo: label.text, nivel: level.text })),
  }
}

const references = (s: string) =>
  [...fold(s).matchAll(/\b(?:detalle|corte|seccion|elevacion)\s*(?:n[°º.]?\s*)?(\d+)\b(?![,.]\d)/g)].map(
    (m) => m[1],
  )

const metric = /(?<![\w.,+−-])\d{1,6}(?:[.,]\d{1,6})?\s*(?:mm|cm|m)\b(?![²³/])/g
const single = /^(\d{1,6}(?:[.,]\d{1,6})?)\s*(mm|cm|m)?\.?$/

function measurement(raw: string) {
  const match = single.exec(metricText(raw).trim())
  if (!match) return
  const [, digits, unit] = match
  try {
    // scalar también rechaza separadores de miles ambiguos. Sin unidad
    // solo comparamos dígitos, nunca asignamos una escala por defecto.
    const size = unit ? scalar(digits + unit) : undefined
    if (!unit && /^0*[1-9]\d*\.\d{3}$/.test(digits)) return
    const value = Number(digits.replace(',', '.'))
    if (value > 0) return { value, size, unit }
  } catch {
    return
  }
}

function readings(text: string) {
  return (metricText(text).match(metric) ?? []).map(measurement).filter((v) => !!v)
}

function supports(source: Source, label: string) {
  const expected = measurement(label)
  if (!expected) return false
  const literal = source.value && measurement(source.value)
  if (literal && !literal.unit) {
    if (expected.value !== literal.value) return false
    if (expected.size) return true
    const local = readings(source.note)
    return local.length === 1 && local[0].value === literal.value
  }
  const claims = readings(source.value || source.note)
  if (expected.size !== undefined) return claims.some((c) => c.size === expected.size)
  if (claims.some((c) => c.value === expected.value)) return true
  // Una lectura convertida puede venir acompañada del literal en la nota.
  return !!literal && readings(source.note).some((m) => m.value === expected.value && m.size === literal.size)
}

// Solo alturas simples declaradas por fuente, nunca extraídas de la pregunta.
// El verificador volverá a leer los originales con las cifras y unidades literales.
export function heightValue(text: string | null) {
  if (!text) return
  const raw = metricText(text.trim()).replace(/\.$/, '')
  if (measurement(raw)?.size) return raw
}

// Anclar la unidad al mismo respaldo. Nunca transferir la de las EETT al plano.
export function alignHeight(source: Source, compared: string, original: Original) {
  const reference = measurement(compared)
  if (!reference?.size) return
  const raw = source.value?.trim()
  const literal = raw && measurement(raw)
  const claims = readings(raw || source.note)
  const explicit = claims[0]
  if (explicit && explicit.size !== reference.size)
    return (
      'La altura citada en ' +
      source.code +
      ' pág. ' +
      source.page +
      ' (' +
      explicit.value +
      ' ' +
      explicit.unit +
      ') no coincide con la comparada (' +
      compared +
      '). Verifica la unidad y la vista de esa fuente o repite la comparación.'
    )
  const label = heightLabels(original.labels ?? [])[0]
  const printed = label && measurement(label.text)
  if (literal && !literal.unit) {
    if (
      literal.value === reference.value ||
      (printed?.size === reference.size && literal.value === printed.value)
    )
      source.value = compared
    else
      return (
        'En ' +
        source.code +
        ' pág. ' +
        source.page +
        ' la lectura carece de unidad y no concuerda con ' +
        compared +
        '. Transcribe la cifra y la unidad de esa misma fuente.'
      )
  }
  if (!original.drawing || !printed || printed.size || explicit?.value === printed.value) return
  // Conversión de un rótulo sin sufijo solo con unidad corroborada en la
  // lectura de esta misma vista, no por cercanía ni por la pregunta.
  const anchor = [reference, ...readings(source.note)].find(
    (m) => m.value === printed.value && m.size === reference.size,
  )
  if (anchor && explicit?.size === reference.size && literal) source.value = label.text + ' ' + anchor.unit
}

export function cropContext(query: string, parent: Original, rows: Label[]) {
  const object = family(query)
  if (!object || !parent.drawing || !parent.detail) return
  const all = parent.labels ?? []
  const candidates = verticalCandidates(all)
  if (candidates.length !== 1 || !all.some((r) => object.test(fold(r.text)))) return
  const { label, level } = candidates[0]
  const contains = (p: Label) => rows.some((r) => r.x === p.x && r.y === p.y && r.text === p.text)
  const same = contains(label)
  const datumVisible = contains(level)
  if (!same && !datumVisible) return
  if (same && datumVisible && rows.some((r) => object.test(fold(r.text)))) return
  // Otro tramo o nivel visible puede corresponder a otro elemento.
  const partial = same && !rows.some((r) => datum.test(fold(r.text)) && (r.x !== level.x || r.y !== level.y))
  return {
    partial,
    rotulo: label.text,
    nivel: level.text,
    falta: !same ? 'la cota vertical' : !datumVisible ? 'el nivel de origen' : 'el elemento',
  }
}

// Cross-check the exact inspected crop. A repeated figure in plan and elevation
// cannot establish that a numbered detail elsewhere labels this particular view.
export function verticalIssue(query: string, sources: Source[], originals: Original[], prose: string) {
  if (!requiresHeight(query)) return
  for (const [i, o] of originals.entries()) {
    if (!o.drawing) continue
    const s = sources[i],
      rows = o.labels ?? []
    if (!o.detail)
      return {
        kind: 'height_no_detail',
        message:
          'Abre un detalle legible del corte o elevación con la cota vertical y sus dos extremos antes de confirmar la altura.',
      }
    const claim = [s.note, s.criterion, s.value].join(' ')
    if (/\b(?:horizontal|en planta|separacion entre postes|longitud del tramo)\b/.test(fold(claim)))
      return {
        kind: 'height_horizontal',
        message:
          'Una distancia en planta no acredita altura. Cita la cota vertical del corte desde el nivel de apoyo al extremo superior.',
      }
    // Repeated collinear labels without any elevation or level marks are
    // usually a chain in plan. Ask for a section instead of guessing an axis.
    if (!rows.some((r) => r.vertical || datum.test(fold(r.text)))) {
      const matches = rows.filter((r) => numericLabel(r.text) && supports(s, r.text))
      const first = matches[0]
      if (first && matches.some((r) => Math.abs(first.y - r.y) < 0.015 && Math.abs(first.x - r.x) > 0.02))
        return {
          kind: 'height_repeated',
          message:
            'La cifra aparece repetida sobre una misma línea. Amplía la sección vertical con ambos extremos para verificar la altura.',
        }
    }
    const visible = references(rows.map((r) => r.text).join(' '))
    if (references(claim + ' ' + prose).some((n) => !visible.includes(n)))
      return {
        kind: 'height_detail_number',
        message:
          'Ese número de detalle no se ve en el recorte. Identifica el corte por sus referencias verticales visibles y la lámina, sin asignarle otro rótulo.',
      }
    const candidates = verticalCandidates(rows)
    if (candidates.length > 1)
      return {
        kind: 'height_ambiguous',
        message:
          'En ' +
          s.code +
          ' pág. ' +
          s.page +
          ' hay varias cotas verticales sobre el nivel. Aísla un solo corte con su origen y borde superior.',
      }
    if (candidates.length === 1 && !supports(s, candidates[0].label.text))
      return {
        kind: readings(s.value || s.note).length ? 'height_label' : 'height_unit',
        message:
          'En ' +
          s.code +
          ' pág. ' +
          s.page +
          ' revisa el rótulo vertical «' +
          candidates[0].label.text +
          '» sobre ' +
          candidates[0].level.text.slice(0, 32) +
          '. ' +
          (readings(s.value || s.note).length
            ? 'La medida citada no coincide. '
            : 'Falta una lectura con unidad válida. ') +
          'Comprueba la cota desde el nivel de origen hasta el borde superior. Indica la medida y su unidad en la fuente y en la comparación. Si la unidad no está respaldada, pide aclaración.',
      }
  }
}

export function checkVertical(...args: Parameters<typeof verticalIssue>) {
  return verticalIssue(...args)?.message
}

// A visually checked figure must be the same literal as the drawing claim,
// never a distance read in plan or the value from the specification.
export function confirmedHeight(
  axis: { vista: string; eje: string; desde: string; hasta: string; rotulo: string },
  source: Source,
  original: Original,
) {
  if (
    !original.detail ||
    !['corte', 'elevacion'].includes(axis.vista) ||
    axis.eje !== 'vertical' ||
    !['terreno', 'piso', 'apoyo'].includes(axis.desde) ||
    axis.hasta !== 'borde_superior'
  )
    return false
  const text = axis.rotulo.trim()
  const verified = measurement(text)
  if (!verified) return false
  const candidates = verticalCandidates(original.labels ?? [])
  if (candidates.length > 1) return false
  if (candidates.length === 1) {
    const { level, label } = candidates[0]
    const origin = /^(?:ntn|(?:nivel(?:de)?)?terrenonatural)/.test(fold(level.text).replace(/[.\s]/g, ''))
      ? 'terreno'
      : 'piso'
    const printed = measurement(label.text)
    if (!printed) return false
    return (
      (printed.size !== undefined && verified.size !== undefined
        ? printed.size === verified.size
        : printed.value === verified.value) &&
      supports(source, label.text) &&
      (!verified.size || supports(source, text)) &&
      axis.desde === origin
    )
  }
  return supports(source, text)
}

// A sheet suffix is not a detail identifier. Keep explicit labels printed
// within the inspected crop. Never infer a detail number from the title block.
export function sheetReference(text: string, code: string, labels: Label[]) {
  const match = /^[A-Z]{2,8}-([A-Z]{1,3}\d{1,4})$/i.exec(code)
  if (!match) return text
  const alias = match[1]
  const detail = new RegExp('\\bdetalle\\s+' + alias + '\\b', 'i')
  if (!detail.test(text) || detail.test(labels.map((l) => l.text).join(' '))) return text
  const sameSheet = new RegExp(detail.source + '(?=\\s+de(?:l plano| la lámina)\\s+' + code + '\\b)', 'gi')
  return text
    .replace(sameSheet, 'detalle')
    .replace(new RegExp(detail.source, 'gi'), 'detalle de la lámina ' + code)
}

// Reuse only literal readings bound to the two compared views. This happens
// BEFORE independent verification, which can still reject the whole proposal.
export function heightReferences(text: string, sources: Source[]) {
  if (sources.length !== 2) return text
  const evidence = sources.map((s) => {
    const value = s.value?.trim()
    if (!value || !measurement(value)?.size) return
    const code = s.code.replace(/[¿?\r\n]/g, ' ').trim()
    if (!code || code.length > 55) return
    return { value, label: code + ' pág. ' + s.page + ' · ' + value }
  })
  const [a, b] = evidence
  if (
    !a ||
    !b ||
    (supports({ ...sources[0], value: text }, a.value) && supports({ ...sources[1], value: text }, b.value))
  )
    return text
  const refs = a.label + ' / ' + b.label
  const updated = text.endsWith('?') ? text.slice(0, -1) + ' (' + refs + ')?' : text + '\n' + refs
  return updated.length <= 900 ? updated : text
}
