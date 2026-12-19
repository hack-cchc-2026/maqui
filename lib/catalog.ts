import { DEFAULT_REVISION } from './revision'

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

// El prefijo de especialidad puede ir separado de la lámina (ARQ_A1).
// Solo se interpreta una posición de código. Un A1 suelto puede ser el papel.
const sheet = /^(arq|au|a|b|c|est|estr|e|san|s|elec|el|d|hvac|pci)[- ]?(\d{1,5})(?:[- ](\d{2}))?\b(?![./]\d)/i
const areaCodes = {
  Arquitectura: 'ARQ',
  Estructuras: 'EST',
  Sanitaria: 'SAN',
  Electricidad: 'ELEC',
  Ventilación: 'HVAC',
  Terminaciones: 'TER',
  Carpintería: 'CARP',
  Gas: 'GAS',
  'Protección contra incendios': 'PCI',
  Topografía: 'TOPO',
  'Obras civiles': 'OC',
} satisfies Record<keyof typeof areas, string>
const byPrefix = new Map(Object.entries(areaCodes).map(([area, prefix]) => [prefix, area]))
byPrefix.set('ESTR', 'Estructuras')
const areaPrefix = new RegExp('^(' + [...byPrefix.keys()].join('|') + ')[._ -]+', 'i')

export function planCode(discipline: string, leaf: string) {
  const prefix = areaCodes[discipline as keyof typeof areas]
  return leaf && typeof prefix === 'string' ? prefix + '-' + leaf : leaf
}

// Solo para comparar fuentes. El resultado conserva letras, guiones y ceros del cajetín.
function comparable(value: string) {
  return value
    .toUpperCase()
    .replace(/-(?=\d)/g, '')
    .replace(/(^|[A-Z])0+(?=\d)/g, '$1')
}
const inlineSheet =
  /^(?:codigo(?: de (?:plano|lamina))?|cod\.?|lamina|plano n[°ºo.]+)[ \t:#]+((?:[a-z]{1,10}-){0,3}[a-z]{0,8}\d{1,6}[a-z]?|au)\b(?![./]\d)/i

function sheetId(value: string) {
  const normalized = value.trim().replace(/\s*-\s*/g, '-')
  if (/^au$/i.test(normalized)) return 'AU'
  return /^(?:[a-z]{1,10}-){0,3}[a-z]{0,8}\d{1,6}[a-z]?$/i.test(normalized) ? normalized.toUpperCase() : ''
}

function namedSheet(base: string) {
  const sanitary = /^san[. -]+(?:plano[ -]+)?(ap|as)\s*-?\s*(\d{1,3})(?:\s+de\s+(\d{1,3}))?\b/.exec(base)
  if (sanitary && (!sanitary[3] || Number(sanitary[2]) <= Number(sanitary[3])))
    return { code: 'SAN-' + sanitary[1].toUpperCase() + '-' + sanitary[2].padStart(2, '0') }

  const prefix = areaPrefix.exec(base)
  const body = prefix ? base.slice(prefix[0].length) : base
  const entry = /^(?:plano|lamina)\s*(?:n[°ºo.]+)?[ #:-]+/i
  const head = body.replace(entry, '')
  // Conservar códigos compuestos ya normalizados, como ARQ-DET-01.
  if (/^[a-z]+-[a-z]+-\d+\b/.test(base)) return
  const custom = prefix && /^((?:[a-z]{1,8}-?)?\d{1,6}[a-z]?)(?:-(\d{2}))?\b/.exec(head)
  if (custom) return { code: custom[1].toUpperCase(), revision: custom[2] }
  const m = sheet.exec(head) ?? sheet.exec(base)
  if (m) return { code: sheetId(m[1] + (m[0][m[1].length]?.match(/[- ]/) ? '-' : '') + m[2]), revision: m[3] }
  if (prefix && /^au\b/.test(body)) return { code: 'AU' }

  // También se exporta como «EST_proyecto estructura-Plano - B1».
  const last = /\b(?:plano|lamina)[ :-]+([a-z]{1,5}-?\d{1,5})$/i.exec(body)
  if (last) return { code: sheetId(last[1]) }
}

const prefixes: Record<string, string> = {
  a: 'Arquitectura',
  c: 'Arquitectura',
  au: 'Arquitectura',
  b: 'Estructuras',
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
export function titleBlockCells(items: readonly (TextRun | { type: string })[]) {
  const runs = items.slice(0, 30000).filter((item): item is TextRun => 'str' in item && !!item.str.trim())
  const revisions = new Set<string>()
  const codes = new Set<string>()
  const inlineCodes = new Set<string>()
  let labels = 0
  for (const label of runs) {
    const text = fold(label.str.trim())
    const inline = inlineSheet.exec(text)
    // «Lámina A3» puede remitir a otra hoja dentro de un detalle.
    // Un campo explícito en línea solo se usa si no se encontró su casilla.
    if (inline && inline[0].length === text.length && /[:#]/.test(text)) {
      const code = sheetId(inline[1])
      if (code) inlineCodes.add(code)
      continue
    }
    const isRev = /^(rev(ision)?|version)[ .:]*$/.test(text)
    const isSheet = /^(?:lamina|codigo(?: de (?:plano|lamina))?|plano n[°ºo.]+)[ .:#]*$/.test(text)
    if ((!isRev && !isSheet) || !label.height) continue
    if (++labels > 32) break
    const [a, b, , , x, y] = label.transform
    const length = Math.hypot(a, b)
    if (!length) continue
    // Proyectar en los ejes del texto permite leer cajetines girados.
    // Solo la celda vecina en esta fila, nunca «Formato» o «Fecha».
    let closest = (isRev ? 4 : 10) * label.height
    let value = ''
    for (const item of runs) {
      if (item === label) continue
      const dx = item.transform[4] - x,
        dy = item.transform[5] - y
      const gap = (dx * a + dy * b) / length - label.width
      if (
        gap < -0.1 * label.height ||
        gap > closest ||
        Math.abs(dy * a - dx * b) / length > 0.4 * label.height
      )
        continue
      value = item.str.trim()
      closest = gap
    }
    if (isRev && /^(?:[a-z]?\d{1,3}|[a-z])$/i.test(value)) revisions.add(value.toUpperCase())
    if (isSheet) {
      const code = sheetId(value)
      if (code) codes.add(code)
    }
  }
  return { revisions: [...revisions], codes: [...(codes.size ? codes : inlineCodes)] }
}

export function revisionCells(items: readonly (TextRun | { type: string })[]) {
  return titleBlockCells(items).revisions
}

function identifiers(source: string, filename = false) {
  const clean = fold(source)
    .replace(/_/g, ' ')
    .replace(/[‐‑‒–—−]/g, '-')
    .trim()
  const revisions = [...clean.matchAll(revision), ...(filename ? clean.matchAll(shortRevision) : [])].map(
    (match) => match[1].toUpperCase(),
  )
  const base = clean.replace(revision, ' ').trim().replace(/-+$/, '')
  const labeled =
    /(?:\b(?:codigo|cod\.?)|^(?:plano|lamina)|\b(?:plano|lamina)\s+n[°ºo.]+)\s*[:#]?\s*([a-z]{1,10}(?:-[a-z0-9]{1,12}){0,5}-\d{1,6}[a-z]?)\b/.exec(
      base,
    )
  const drawing = filename ? namedSheet(base) : undefined
  const inline = inlineSheet.exec(base)
  const header = !filename && /^[a-z]+[- ]\d{2,5}\b/.test(base) ? sheet.exec(base) : null
  const standard = /^nch\s*\d+(?:[./-]\d+)*(?:(?:\.?of\.?|:)\d{4})?/.exec(base)
  const generic = /^(?:[a-z]{1,10}-){1,5}\d{1,6}[a-z]?\b/.exec(base)
  const code =
    drawing?.code ||
    (header && sheetId(header[1] + '-' + header[2])) ||
    (inline && sheetId(inline[1])) ||
    labeled?.[1] ||
    standard?.[0].replace(/ /g, '') ||
    (filename && !/^(?:scan|img|documento|archivo|escaner|pdf)-/i.test(base) && generic?.[0]) ||
    /^(?:oguc|lguc|eett)\b/.exec(base)?.[0] ||
    ''
  if (drawing?.revision) revisions.push(drawing.revision)
  else if (header?.[3]) revisions.push(header[3])
  return { code, revisions }
}

export function classifyPdf(
  filename: string,
  text: string,
  metadataTitle?: string,
  cells: readonly string[] = [],
  sheetCodes: readonly string[] = [],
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
  const explicitArea = areaPrefix.exec(stem)?.[1].toUpperCase()
  const fileCode = ids[0].code.toUpperCase()
  const area = explicitArea || areaPrefix.exec(sheetCodes[0] || fileCode)?.[1].toUpperCase()
  const leaf = (value: string) => {
    const upper = value.toUpperCase()
    const prefix = areaPrefix.exec(upper)
    return prefix && byPrefix.get(prefix[1]) === byPrefix.get(area || '')
      ? upper.slice(prefix[0].length)
      : upper
  }
  const prints = [...new Set(sheetCodes.map(leaf))]
  const fileLeaf = leaf(fileCode)
  const conflict =
    prints.length > 1 || (prints.length === 1 && fileLeaf && comparable(prints[0]) !== comparable(fileLeaf))
  const code = conflict
    ? ''
    : (prints[0] || fileCode || ids[1].code || ids[2].code).toUpperCase().slice(0, 160)
  const codeNote = conflict
    ? ' · Códigos distintos (' +
      [...new Set([fileLeaf, ...prints].filter(Boolean))].join(', ') +
      '). Confirma el código.'
    : prints.length
      ? fileCode
        ? ' · Lámina ' + sheetCodes[0] + ' confirmada en el cajetín'
        : ' · Código leído en el cajetín'
      : ''
  const candidates = new Set([
    ...cells,
    ...ids
      .filter((v) => conflict || !v.code || comparable(leaf(v.code)) === comparable(leaf(code)))
      .flatMap((v) => v.revisions),
  ])
  const rev = candidates.size === 1 ? [...candidates][0] : ''
  const revisionNote =
    candidates.size > 1
      ? ' · Revisiones contradictorias (' + [...candidates].join(', ') + '). Confirma la vigente.'
      : cells.length && rev
        ? ' · Revisión ' + rev + ' leída en el cajetín'
        : ''
  const drawing = sheet.exec(code)
  const sources = [stem, metadata, raw.slice(0, 180), raw]
  const kind =
    filenameKind ||
    (prints.length ||
    (area && fileCode) ||
    code.startsWith('SAN-AP-') ||
    code.startsWith('SAN-AS-') ||
    code === 'AU'
      ? { label: 'Plano', signal: code }
      : undefined) ||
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
    (area && byPrefix.get(area)) ||
    matchRule(areas, stem)?.label ||
    (drawing && prefixes[drawing[1].toLowerCase()]) ||
    [code, ...sources].map((s) => matchRule(areas, s)).find(Boolean)?.label ||
    'General'
  const reason = kind
    ? 'Se detectó «' + kind.signal + '»'
    : raw
      ? 'Sin señales claras del tipo de documento'
      : 'Sin texto legible ni tipo identificable'
  const sheetCode = kind?.label === 'Plano' ? leaf(code) : ''
  return {
    sheetCode,
    code: sheetCode ? planCode(discipline, sheetCode) : code,
    rev,
    title: title.slice(0, 160),
    type: kind?.label || 'Otro',
    discipline,
    revisionConflict: candidates.size > 1,
    codeConflict: Boolean(conflict),
    reason: reason + codeNote + revisionNote,
  }
}

// No confundir un 0 impreso con uno sugerido. Solo el segundo se puede
// sustituir en lote y nunca debe desplazar una revisión vigente por sí solo.
export function suggestPdf(...args: Parameters<typeof classifyPdf>) {
  const data = classifyPdf(...args)
  const automaticRev = !data.rev && !data.revisionConflict
  if (automaticRev) data.rev = DEFAULT_REVISION
  return { data, automaticRev }
}
