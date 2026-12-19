// Las reglas se aplican por fuente para que una cita en el cuerpo no desplace a la portada.
const kinds = {
  'Bases administrativas': /\bbases administrativas\b/,
  'Especificaciones técnicas': /\b(?:e\s*e\s*t\s*t|especificaciones? tecnicas?)\b/,
  'Memoria de cálculo': /\bmemoria (?:de )?(?:calculo|estructural)\b/,
  'Ficha técnica': /\bficha tecnica\b/,
  Informe: /\b(?:informe|estudio de mecanica de suelos)\b/,
  Acta: /\bacta\b/,
  Contrato: /\b(?:contrato|subcontrato)\b/,
  Presupuesto: /\b(?:presupuesto|itemizado|analisis de precios unitarios)\b/,
  Plano: /\b(?:planos?|lamina|planta|elevaciones?|cortes y detalles|escala 1 \d+)\b/,
  Normativa:
    /\b(?:normativa|nch ?\d+|norma chilena|oguc|lguc|ordenanza general de urbanismo|decreto supremo|ley \d+)\b/,
  Referencia: /\b(?:ref|referencias?|catalogo|manual)\b/,
}
const areas = {
  Arquitectura: /\b(?:arq|arquitectura|arquitectonic[ao]s?)\b/,
  Estructuras:
    /\b(?:est|estr|estructuras?|estructurales?|estructural|fundaciones|enfierradura|hormigon armado)\b/,
  Sanitaria: /\b(?:san|sanitari[ao]s?|alcantarillado|agua potable|aguas lluvias|riego)\b/,
  Electricidad: /\b(?:elec|electricidad|electric[ao]s?|alumbrado|fuerza y control)\b/,
  Ventilación: /\b(?:hvac|climatizacion|ventilacion|extraccion de aire)\b/,
  Terminaciones: /\b(?:terminaciones|revestimientos|pavimentos interiores)\b/,
  Carpintería: /\b(?:carpinteria|quincalleria)\b/,
  Gas: /\bgas\b/,
  'Protección contra incendios': /\b(?:pci|contra incendios?|red humeda|red seca)\b/,
  Topografía: /\btopograf(?:ia|ic[ao])\b/,
  'Obras civiles': /\b(?:obras civiles|vialidad|pavimentacion)\b/,
}
export const documentTypes: readonly string[] = [
  'Plano',
  'Normativa',
  ...Object.keys(kinds).filter((k) => k !== 'Plano' && k !== 'Normativa'),
  'Otro',
]
export const disciplines: readonly string[] = ['General', ...Object.keys(areas)]

function fold(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}
function words(value: string) {
  return fold(value)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}
function matchRule(rules: Record<string, RegExp>, source: string) {
  const normalized = words(source)
  for (const [label, pattern] of Object.entries(rules)) {
    const signal = pattern.exec(normalized)
    if (signal) return { label, signal: signal[0] }
  }
}

const sheet = /^(arq|a|est|estr|e|san|s|elec|el|d|hvac|pci)[-_ ](\d{2,5})(?:[-_ ](\d{2}))?\b/i
const prefixes: Record<string, string> = {
  a: 'Arquitectura',
  e: 'Estructuras',
  s: 'Sanitaria',
  el: 'Electricidad',
  d: 'Carpintería',
}
// En un plano «RH» y «Rp» pueden designar elementos. Una R aislada
// solo se admite como abreviatura numérica en el nombre de archivo.
const revision =
  /\b(?:rev(?:ision)?|version)(?![a-z]{2})[ \t]*[.:#-]?[ \t]*([a-z]?\d{1,3}|[a-z])\b(?![./-][a-z0-9])/gi
const shortRevision = /\br[ .-]?(\d{1,3})\b(?![./-]\d)/gi
type TextRun = { str: string; transform: number[]; width: number; height: number }

// PDF.js entrega los textos en orden de dibujo. Una casilla a la derecha
// del rótulo puede aparecer mucho después en la secuencia extraída.
export function revisionCells(items: readonly (TextRun | { type: string })[]) {
  const runs = items.slice(0, 30000).filter((item): item is TextRun => 'str' in item && !!item.str.trim())
  const values = new Set<string>()
  let labels = 0
  for (const label of runs) {
    if (
      !/^(rev(ision)?|version)[ .:]*$/.test(fold(label.str.trim())) ||
      !label.height ||
      label.transform[1] !== 0
    )
      continue
    if (++labels > 32) break
    const right = label.transform[4] + label.width
    const row = runs.filter((item) => {
      const gap = item.transform[4] - right
      return (
        item !== label &&
        gap >= -0.1 * label.height &&
        gap <= 4 * label.height &&
        Math.abs(item.transform[5] - label.transform[5]) <= 0.4 * label.height
      )
    })
    const value = row.sort((a, b) => a.transform[4] - b.transform[4])[0]?.str.trim()
    if (value && /^(?:[a-z]?\d{1,3}|[a-z])$/i.test(value)) values.add(value.toUpperCase())
  }
  return [...values]
}

function identifiers(source: string, filename = false) {
  const clean = fold(source).replace(/_/g, ' ').trim()
  const revisions = [...clean.matchAll(revision), ...(filename ? clean.matchAll(shortRevision) : [])].map(
    (match) => match[1].toUpperCase(),
  )
  const base = clean.replace(revision, ' ').trim().replace(/-+$/, '')
  const labeled =
    /(?:\b(?:codigo|cod\.?)|^(?:plano|lamina)|\b(?:plano|lamina)\s+n[°ºo.]+)\s*\s*[:#]?\s*([a-z]{1,10}(?:-[a-z0-9]{1,12}){0,5}-\d{1,6}[a-z]?)\b/.exec(
      base,
    )
  const drawing = sheet.exec(base)
  const standard = /^nch\s*\d+(?:[./-]\d+)*(?:(?:\.?of\.?|:)\d{4})?/.exec(base)
  const generic = /^(?:[a-z]{1,10}-){1,5}\d{1,6}[a-z]?\b/.exec(base)
  const code = drawing
    ? drawing[1] + '-' + drawing[2]
    : labeled?.[1] ||
      standard?.[0].replace(/ /g, '') ||
      (filename && !/^(?:scan|img|documento|archivo|escaner|pdf)-/i.test(base) && generic?.[0]) ||
      /^(?:oguc|lguc|eett)\b/.exec(base)?.[0] ||
      ''
  if (drawing?.[3]) revisions.push(drawing[3])
  return { code, revisions }
}

export function classifyPdf(
  filename: string,
  text: string,
  metadataTitle?: string,
  cells: readonly string[] = [],
) {
  const stem = (filename || '')
    .split(/[\\/]/)
    .pop()!
    .replace(/\.pdf$/i, '')
    .trim()
  const raw = (text || '').slice(0, 12000).replace(/\s+/g, ' ').trim()
  const metadata = (metadataTitle || '')
    .slice(0, 512)
    .trim()
    .replace(/\.pdf$/i, '')
  const filenameKind = matchRule(kinds, stem)
  // Un nombre descriptivo distingue láminas cuyo título interno es solo el nombre de la obra.
  const descriptive =
    filenameKind && !matchRule(kinds, metadata) && /[a-z]{4,}/i.test(stem.replace(/^(?:[a-z]+-)+\d+\s*/i, ''))
  const title =
    (descriptive && stem.replace(/_/g, ' ').replace(/^(?:[a-z]+-)+\d+\s+(?:rev[. ]+\w+\s+)?/i, '')) ||
    (!/[\\/]/.test(metadata) &&
      !/^(?:layout\d*|untitled|sin titulo|microsoft word|autocad|documento\d*|model)\b/.test(
        words(metadata),
      ) &&
      words(metadata) &&
      metadata) ||
    stem.replace(/_/g, ' ') ||
    'Sin título'
  const ids = [identifiers(stem, true), identifiers(metadata), identifiers((text || '').slice(0, 12000))]
  const code = (ids.find((v) => v.code)?.code || '').toUpperCase().slice(0, 160)
  const candidates = new Set([
    ...cells,
    ...ids.filter((v) => !v.code || v.code.toUpperCase() === code).flatMap((v) => v.revisions),
  ])
  const rev = candidates.size === 1 ? [...candidates][0] : ''
  const revisionNote =
    candidates.size > 1
      ? ' · Revisiones contradictorias (' + [...candidates].join(', ') + '). Confirma la vigente.'
      : ''
  const drawing = sheet.exec(code)
  const sources = [stem, metadata, raw.slice(0, 180), raw]
  const kind =
    filenameKind ||
    (drawing && { label: 'Plano', signal: code }) ||
    sources
      .slice(1)
      .map((s) => matchRule(kinds, s))
      .find(Boolean)
  const discipline =
    (kind?.label === 'Bases administrativas' && 'General') ||
    (kind?.label === 'Especificaciones técnicas' &&
      filenameKind?.label === kind.label &&
      !matchRule(areas, stem) &&
      !matchRule(areas, metadata) &&
      'General') ||
    (drawing && prefixes[drawing[1].toLowerCase()]) ||
    [code, ...sources].map((s) => matchRule(areas, s)).find(Boolean)?.label ||
    'General'
  const reason = kind
    ? 'Se detectó «' + kind.signal + '»'
    : raw
      ? 'Sin señales claras del tipo de documento'
      : 'Sin texto legible ni tipo identificable'
  return {
    code,
    rev,
    title: title.slice(0, 160),
    type: kind?.label || 'Otro',
    discipline,
    revisionConflict: candidates.size > 1,
    reason: reason + revisionNote,
  }
}
