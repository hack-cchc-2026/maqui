import { z } from 'zod'
import { scalar } from './geometry'
import type { VerticalHint } from './regions'
import { fold, openingCode } from './topics'

const name = z.string().trim().min(1).max(80)
const length = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .describe('Longitud escrita con unidad, sin separador de miles')
const segment = z.object({
  desde: name,
  hasta: name,
  valor: length,
  funcion: z.enum(['antepecho', 'elemento', 'espesor', 'luz', 'otro']),
  acumulada: length
    .nullable()
    .describe('Cota impresa desde el origen hasta este extremo, null si no aparece'),
})
const dimension = z.object({
  pageKey: name,
  elemento: name.describe('Código del modelo si existe. Una sola pieza por lectura.'),
  sector: name,
  etapa: name,
  eje: z.enum(['horizontal', 'vertical']),
  magnitud: z.enum([
    'elemento',
    'fabricacion',
    'antepecho',
    'total_desde_piso',
    'luz',
    'parcial',
    'acumulada',
    'total',
  ]),
  referencia: z.enum(['interior', 'exterior', 'nominal', 'ejes', 'niveles', 'bordes_elemento']),
  desde: name,
  hasta: name,
  valor: length,
  cadena: z
    .object({ total: length, tramos: z.array(segment).min(2).max(12) })
    .nullable()
    .describe(
      'Tramos consecutivos de abajo arriba o de izquierda a derecha. Null solo para una medida directa sin cadena.',
    ),
})
// A schedule gives both axes in a single row. Expand it into the same
// measurements as the general form before checking any values.
const scheduleRow = z.object({
  pageKey: name,
  modeloVentana: name,
  bordesMismoModeloYEtapaDeProyecto: z.boolean(),
  ancho: length,
  altoElemento: length,
  cadenaVertical: z
    .object({ antepecho: length, totalDesdePiso: length })
    .nullable()
    .describe('Obligatoria si se ven parciales. Null si solo consta el alto directo.'),
})
export const scheduleInput = z.object({
  lecturas: z
    .array(
      scheduleRow.extend({
        modeloVentana: name.describe(
          'Solo el código literal de una ventana, sin añadir nombres ni cifras de medida.',
        ),
        bordesMismoModeloYEtapaDeProyecto: z
          .boolean()
          .describe(
            'true si en ambas fuentes se mide entre bordes del mismo modelo en proyecto. Los valores pueden diferir.',
          ),
      }),
    )
    .min(2)
    .max(8),
})

// Use the short schema only for a named design schedule with a detectable
// chain for every requested model. The same axis and sum checks still apply.
export function canUseSchedule(text: string, hints: VerticalHint[]) {
  const t = fold(text)
  const ids = openingCode(text)?.split(' y ') ?? []
  return (
    !!ids.length &&
    ids.length <= 4 &&
    /\bcuadro\b/.test(t) &&
    /\bventanas?\b/.test(t) &&
    !/\b(?:interior|exterior|luz libre|antepecho|ejes?|fabricacion de|altura de fabricacion|vano|marco|puertas?)\b/.test(
      t,
    ) &&
    ids.every((id) => hints.filter((h) => openingCode(h.code) === id).length === 1)
  )
}

export const dimensionInput = z.object({
  lecturas: z
    .array(z.union([scheduleRow, dimension]))
    .min(1)
    .max(16),
})
export function checkReadings(
  rows: z.infer<typeof dimensionInput>['lecturas'],
  pages: Map<string, DimensionPage>,
  text: string,
) {
  const expanded: Dimension[] = []
  for (const row of rows) {
    if (!('modeloVentana' in row)) {
      expanded.push(row)
      continue
    }
    const { pageKey, modeloVentana, ancho, altoElemento, cadenaVertical } = row
    const code = openingCode(modeloVentana)
    requireValue(
      code && /^v[- ]?\d{1,3}$/i.test(modeloVentana),
      'Usa solo el código en modeloVentana, sin texto adicional. Separa los modelos por página.',
    )
    requireValue(
      row.bordesMismoModeloYEtapaDeProyecto,
      'Confirma que el ancho y alto corresponden a bordes homólogos del modelo en la misma etapa del proyecto. Si las referencias son distintas, usa las lecturas por eje o pide contexto.',
    )
    const base = {
      pageKey,
      elemento: code,
      sector: 'Cuadro de ventanas',
      etapa: 'Proyecto',
      magnitud: 'elemento',
      referencia: 'bordes_elemento',
    } as const
    expanded.push({
      ...base,
      eje: 'horizontal',
      desde: 'Borde izquierdo',
      hasta: 'Borde derecho',
      valor: ancho,
      cadena: null,
    })
    expanded.push({
      ...base,
      eje: 'vertical',
      desde: 'Borde inferior',
      hasta: 'Borde superior',
      valor: altoElemento,
      cadena: cadenaVertical
        ? {
            total: cadenaVertical.totalDesdePiso,
            tramos: [
              {
                desde: 'Piso',
                hasta: 'Borde inferior',
                valor: cadenaVertical.antepecho,
                funcion: 'antepecho',
                acumulada: null,
              },
              {
                desde: 'Borde inferior',
                hasta: 'Borde superior',
                valor: altoElemento,
                funcion: 'elemento',
                acumulada: null,
              },
            ],
          }
        : null,
    })
  }
  requireValue(expanded.length <= 16, 'Acota la comparación a los modelos afectados.')
  const result = checkDimensions(expanded, pages, text)
  // The two axis readings share the same scope. Present one line per model.
  let scheduleCodes: string[] = []
  let interchanged = false
  if (rows.every((row) => 'modeloVentana' in row)) {
    scheduleCodes = [...new Set(rows.map((r) => model(r.modeloVentana)))].sort()
    if (result.conflict && scheduleCodes.length === 2 && result.evidence.size === 2 && rows.length === 4) {
      const [a, b] = Array.from(result.evidence.keys(), (key) =>
        scheduleCodes.map((code) => {
          const r = rows.find((row) => row.pageKey === key && model(row.modeloVentana) === code)
          return r && [scalar(r.ancho), scalar(r.altoElemento)].join('x')
        }),
      )
      interchanged = !!a[0] && !!a[1] && a[0] !== a[1] && a[0] === b[1] && a[1] === b[0]
    }
    for (const [key, source] of result.evidence) {
      const schedule = rows.filter((row) => row.pageKey === key)
      source.values = schedule.map((r) => r.modeloVentana + ' · ' + r.ancho + ' × ' + r.altoElemento)
      source.notes = [
        'Ancho × alto del elemento entre bordes',
        ...schedule.flatMap((r) =>
          r.cadenaVertical
            ? [
                r.modeloVentana +
                  ' · Antepecho ' +
                  r.cadenaVertical.antepecho +
                  ' + alto ' +
                  r.altoElemento +
                  ' = ' +
                  r.cadenaVertical.totalDesdePiso +
                  ' desde piso',
              ]
            : [],
        ),
      ]
    }
  }
  return { ...result, scheduleCodes, interchanged }
}

// Never copy free-form lengths into a checked schedule. The exact alternatives
// are inserted from the validated source rows alongside this text.
export function scheduleDraft(codes: string[], conflict: boolean) {
  const models = new Intl.ListFormat('es-CL', { type: 'conjunction' }).format(
    codes.map((c) => c.replace(/^V-0?/, 'V')),
  )
  const scope = (codes.length > 1 ? 'las ventanas ' : 'la ventana ') + models
  return {
    subject: 'Dimensiones de ' + scope,
    summary: conflict
      ? 'Las fuentes asignan dimensiones distintas a ' +
        scope +
        '. Las medidas se presentan como ancho por alto del elemento.'
      : 'Las dimensiones de ' + scope + ' coinciden en las fuentes comparadas.',
    question: conflict
      ? '¿Qué ancho y alto deben regir para ' + scope + ' y qué antecedente debe rectificarse?'
      : '¿Qué dimensiones indican los documentos para ' + scope + '?',
    pending: conflict ? 'Confirmación de las dimensiones aplicables.' : '',
  }
}
export type Dimension = z.infer<typeof dimension>
export type DimensionPage = { sheet: string; hints: VerticalHint[] }
const norm = (v: string) => fold(v.trim()).replace(/\s+/g, ' ')
const model = (s: string) => openingCode(s) || norm(s)
const role = {
  elemento: 'del elemento',
  fabricacion: 'de fabricación',
  antepecho: 'de antepecho',
  total_desde_piso: 'total desde piso',
  luz: 'libre',
  parcial: 'parcial',
  acumulada: 'acumulada',
  total: 'total',
}
function requireValue(value: unknown, message: string): asserts value {
  if (!value) throw Error(message)
}
const same = (a: string, b: string) => norm(a) === norm(b)
const format = (nm: number) => (nm / 1e6).toLocaleString('es-CL', { maximumFractionDigits: 6 }) + ' mm'

export const dimensionGuide =
  '\nRegla específica de cotas. Usa comparar_cotas en lugar de comparar_especificaciones o comparar_medidas para dimensiones de ventanas o puertas, antepechos, referencias interiores o exteriores y cadenas de cotas. Incluye en una llamada cada fuente, modelo, eje, magnitud y referencia solicitada. Usa los mismos tramos si desglosas varias magnitudes en una cadena. Para comparar las medidas de ventanas entre cuadro y EETT, prefiere el formato corto modeloVentana. Una fila por modelo y página, con ancho y altoElemento (solo la ventana), confirma bordesMismoModeloYEtapaDeProyecto solo si se trata de los mismos bordes del modelo en proyecto. En plano con parciales incluye cadenaVertical con antepecho y totalDesdePiso. En EETT con medidas directas usa cadenaVertical null. Transcribe con unidades m, cm o mm. Para otras referencias o cadenas más complejas usa una lectura por eje. Lee líneas auxiliares, flechas, caras, origen y unidad. Usa nombres idénticos solo para extremos homólogos. Distingue elemento (entre bordes), fabricacion (solo si lo dice el documento), luz interior, antepecho (piso a borde inferior) y total_desde_piso (piso a borde superior). Si hay cadena transcribe todos los parciales y la total impresa, con las acumuladas visibles. No inventes tramos ni ajustes valores para cuadrar la suma. cadenasVerticalesPosibles indica rótulos cercanos sin unidad, lower abajo, upper arriba. Verifica en imagen. Si faltan datos usa missing. Con comparar_cotas identifica los modelos y el conflicto en lenguaje natural, omite cifras de longitud en asunto, resumen, pregunta y pendiente aunque la plantilla pida valores. El servidor incorpora las medidas en el resumen y las fuentes.'

const chainQuery =
  /\b(?:cadenas? de cotas|cotas? (?:acumuladas?|parciales?|encadenadas?)|suma de (?:las )?(?:cotas|parciales)|(?:tramos|parciales) (?:no )?suman)\b/
const sided =
  /\b(?:medidas?|dimension(?:es)?|anchos?|alturas?|diametros?|cotas?|caras?|luces) (interior|exterior)(?:es)?\b/
const fromFloor =
  /\b(?:desde (?:el )?(?:piso|npt)|(?:piso|npt) (?:a|al|hasta) (?:el )?(?:dintel|cabezal|borde superior))\b/
const bothSides =
  /\b(?:interior(?:es)? (?:y|o|con|vs\.?) exterior|exterior(?:es)? (?:e|y|o|con|vs\.?) interior)/
const factoryHeight = /\b(?:altura|alto) (?:de|para) fabricacion\b/
const windowModel = (code: string) => !!openingCode(code) || /\b(?:ventanas?|ventanales?)\b/.test(norm(code))
export function needsDimensions(text: string) {
  const t = fold(text)
  return (
    chainQuery.test(t) ||
    sided.test(t) ||
    fromFloor.test(t) ||
    factoryHeight.test(t) ||
    /\b(?:antepechos?|(?:altura|alto|ancho|medidas?) de fabricacion|altura total desde (?:el )?piso)\b/.test(
      t,
    ) ||
    (/\b(?:ventanas?|ventanales?|puertas?|marcos?|v[- ]?\d{1,3})\b/.test(t) &&
      /\b(?:alturas?|altos?|anchos?|anchura|medidas?|dimension(?:es)?|cotas?|luz libre)\b/.test(t) &&
      !/\b(?:vigas?|ductos?)\b/.test(t))
  )
}

export function hasLength(text: string) {
  return /\d[.,]\d|\d\s*(?:mm|cm|m|metros?|milimetros?|centimetros?|pulgadas?|pulg|in)\b|\d\s*(?:["″]|(?:[x×]|por)\s*\d)/.test(
    fold(text)
      .replace(/\b\d+(?:\.\d+){2,}\b/g, ' ')
      .replace(/(?:partida|seccion|numeral|§)\s*\d+\.\d+/g, ' '),
  )
}

const floor = (v: string) => /\b(?:piso|suelo|npt|n\.p\.t)\b/.test(norm(v))
const identified = (v: string) =>
  !/\bp\d+_[\da-f]{8,}\b/i.test(v) &&
  !hasLength(v) &&
  !!norm(v) &&
  !/^(-|\?|n\/a|sin dato|no consta|no aplica|no indicado|desconocid[ao]|ilegible)$/.test(norm(v))

function checkChain(d: Dimension, hint?: VerticalHint) {
  const value = scalar(d.valor)
  const { cadena } = d
  if (!cadena) {
    requireValue(
      !hint && !['acumulada', 'parcial'].includes(d.magnitud),
      hint
        ? 'Falta el desglose vertical en el plano para ' +
            hint.code +
            '. Comprueba los rótulos inferior, superior y total en la imagen. Transcribe el antepecho y totalDesdePiso en cadenaVertical y solo la ventana en altoElemento.'
        : 'Falta desglosar la cadena de cotas. Amplía el detalle o deja el caso pendiente.',
    )
    return ''
  }
  const { total, tramos } = cadena
  const target = scalar(total)
  const points = new Map<string, number>([[norm(tramos[0].desde), 0]])
  let sum = 0n
  for (const [i, t] of tramos.entries()) {
    requireValue(identified(t.desde) && identified(t.hasta), 'Falta identificar los extremos de un tramo.')
    if (t.funcion === 'antepecho')
      requireValue(
        i === 0 && floor(t.desde) && d.eje === 'vertical',
        'El antepecho parte del piso en el primer tramo vertical.',
      )
    requireValue(!i || same(t.desde, tramos[i - 1].hasta), 'La cadena tiene un salto entre extremos.')
    requireValue(!points.has(norm(t.hasta)), 'La cadena se solapa o repite un extremo.')
    points.set(norm(t.hasta), i + 1)
    sum += BigInt(scalar(t.valor))
    if (t.acumulada !== null)
      requireValue(
        sum === BigInt(scalar(t.acumulada)),
        'La cota acumulada no coincide con los parciales anteriores.',
      )
  }
  requireValue(
    sum === BigInt(target),
    'Los parciales no suman la cota total. Relee las líneas auxiliares sin ajustar cifras.',
  )
  const start = points.get(norm(d.desde)),
    end = points.get(norm(d.hasta))
  requireValue(
    start !== undefined && end !== undefined && start < end,
    'Los extremos elegidos no delimitan un tramo de esta cadena.',
  )
  const selected = tramos.slice(start, end)
  requireValue(
    selected.reduce((n, t) => n + BigInt(scalar(t.valor)), 0n) === BigInt(value),
    'La lectura no corresponde a los extremos elegidos.',
  )
  const whole = start === 0 && end === tramos.length
  if (d.magnitud === 'total' || d.magnitud === 'total_desde_piso')
    requireValue(whole, 'Una cota total debe abarcar toda la cadena.')
  if (d.magnitud === 'parcial') requireValue(selected.length === 1, 'Un parcial corresponde a un solo tramo.')
  if (d.magnitud === 'acumulada')
    requireValue(
      start === 0 && tramos[end - 1].acumulada !== null,
      'Falta la acumulada explícita desde el origen.',
    )
  if (d.magnitud === 'antepecho')
    requireValue(
      start === 0 && end === 1 && selected[0].funcion === 'antepecho',
      'El antepecho empieza en el piso y termina en el borde inferior.',
    )
  if (d.magnitud === 'luz')
    requireValue(
      selected.every((t) => t.funcion === 'luz' || t.funcion === 'elemento'),
      'La luz libre excluye los espesores de los bordes.',
    )
  if (['elemento', 'fabricacion'].includes(d.magnitud))
    requireValue(
      selected.every((t) => t.funcion === 'elemento'),
      'La dimensión del elemento no puede incluir antepecho ni otros tramos.',
    )
  if (hint) {
    requireValue(
      tramos.length === 2 && tramos[0].funcion === 'antepecho' && tramos[1].funcion === 'elemento',
      'Verifica en la imagen el parcial inferior y el superior de la ventana.',
    )
    // The PDF labels have no unit. Only check a consistent scale, never assume it.
    requireValue(
      ['m', 'cm', 'mm'].some((unit) =>
        [hint.lower, hint.upper, hint.total].every(
          (raw, i) => scalar(raw + unit) === scalar([tramos[0].valor, tramos[1].valor, total][i]),
        ),
      ),
      'Las cotas transcritas no concuerdan con los rótulos verticales. Amplía la vista y comprueba el código.',
    )
  }
  return (
    tramos
      .map((t) => t.funcion + ' ' + t.valor + (t.acumulada ? ' (acum. ' + t.acumulada + ')' : ''))
      .join(' + ') +
    ' = ' +
    total +
    ' (' +
    [tramos[0].desde, ...tramos.map((t) => t.hasta)].join(' → ') +
    ')'
  )
}

export function checkDimensions(lecturas: Dimension[], pages: Map<string, DimensionPage>, text: string) {
  const t = norm(text)
  const requested = (/\b(?:viga|vigas|ductos?)\b/.test(t) ? undefined : openingCode(text))?.split(' y ') ?? []
  const groups = new Map<string, Dimension[]>()
  const chains = new Map<string, string>()
  const evidence = new Map<string, { values: string[]; notes: string[] }>()
  const differences: string[] = []
  let conflict = false
  for (const d of lecturas) {
    const page = pages.get(d.pageKey)
    requireValue(page, 'La cota no pertenece a una página abierta.')
    const code = model(d.elemento)
    requireValue(!code.includes(' y ') || !openingCode(code), 'Separa los modelos.')
    if (requested.length) requireValue(requested.includes(code), 'La lectura corresponde a otro modelo.')
    requireValue(!same(d.desde, d.hasta), 'Faltan dos extremos diferentes.')
    requireValue(
      [d.desde, d.hasta, d.sector, d.etapa, d.elemento].every(identified),
      'Falta identificar el elemento, etapa, sector o extremos.',
    )
    if (['antepecho', 'total_desde_piso'].includes(d.magnitud))
      requireValue(d.eje === 'vertical' && floor(d.desde), 'Verifica el origen vertical en el piso.')
    if (d.magnitud === 'luz')
      requireValue(d.referencia === 'interior', 'La luz libre se mide entre caras interiores.')
    if (['elemento', 'fabricacion'].includes(d.magnitud) && d.eje === 'vertical')
      requireValue(
        !floor(d.desde) || !windowModel(d.elemento),
        'La altura de ventana se mide entre sus bordes, no desde el piso.',
      )
    const side = t.match(sided)?.[1]
    if (side && !bothSides.test(t))
      requireValue(d.referencia === side, 'La referencia no corresponde a la cara solicitada.')
    if (['interior', 'exterior'].includes(d.referencia)) {
      const opposite = d.referencia === 'interior' ? /\bexterior(?:es)?\b/ : /\binterior(?:es)?\b/
      requireValue(
        !opposite.test(norm(d.desde + ' ' + d.hasta)),
        'Los extremos contradicen la referencia interior o exterior.',
      )
    }
    const hint = d.eje === 'vertical' ? page.hints.find((h) => model(h.code) === code) : undefined
    const chain = checkChain(d, hint)
    const id = JSON.stringify([code, d.eje, d.magnitud, d.referencia])
    const group = groups.get(id) ?? []
    requireValue(!group.some((r) => r.pageKey === d.pageKey), 'Se repite la misma magnitud en una fuente.')
    if (d.cadena) {
      const axis = JSON.stringify([code, d.pageKey, d.eje])
      const signature = JSON.stringify(d.cadena)
      requireValue(
        !chains.has(axis) || chains.get(axis) === signature,
        'Usa la misma cadena para desglosar las magnitudes del elemento.',
      )
      chains.set(axis, signature)
    }
    group.push(d)
    groups.set(id, group)
    const source = evidence.get(d.pageKey) ?? { values: [], notes: [] }
    const label = d.eje === 'vertical' ? 'Altura' : windowModel(d.elemento) ? 'Ancho' : 'Dimensión horizontal'
    const sideLabel = ['interior', 'exterior'].includes(d.referencia) ? ' (' + d.referencia + ')' : ''
    source.values.push(d.elemento + ' · ' + label + ' ' + role[d.magnitud] + sideLabel + ' ' + d.valor)
    source.notes.push(
      d.elemento +
        ' · ' +
        d.desde +
        ' → ' +
        d.hasta +
        ' (' +
        d.referencia.replaceAll('_', ' ') +
        ', ' +
        d.sector +
        ', ' +
        d.etapa +
        ')' +
        (chain ? ' · ' + chain : ''),
    )
    evidence.set(d.pageKey, source)
  }
  requireValue(
    new Set([...evidence.keys()].map((k) => pages.get(k)?.sheet)).size === evidence.size,
    'No uses un recorte y su lámina como dos fuentes distintas.',
  )
  if (
    /\b(?:difieren|difiere|discrepancia|entre (?:el )?plano|no (?:coinciden?|calzan?))\b/.test(t) &&
    !chainQuery.test(t)
  )
    requireValue(
      evidence.size >= 2,
      'La discrepancia requiere dos lecturas documentales. Si falta una, usa missing.',
    )
  if (chainQuery.test(t))
    requireValue(
      lecturas.some((r) => r.cadena),
      'Falta comprobar los tramos de la cadena.',
    )
  for (const code of new Set([...requested, ...lecturas.map((d) => model(d.elemento))])) {
    const rows = lecturas.filter((r) => model(r.elemento) === code)
    const axes = rows.map((r) => r.eje)
    requireValue(axes.length, 'Falta comprobar ' + code)
    const heights = rows.filter((r) => r.eje === 'vertical').map((r) => r.magnitud)
    if (factoryHeight.test(t))
      requireValue(heights.includes('fabricacion'), 'Falta la altura explícita de fabricación.')
    if (/\bantepechos?\b/.test(t))
      requireValue(heights.includes('antepecho'), 'Falta comprobar la altura de antepecho.')
    if (fromFloor.test(t) && (!/\bantepechos?\b/.test(t) || /\btotal\b/.test(t)))
      requireValue(heights.includes('total_desde_piso'), 'Comprueba la altura total desde piso.')
    if (sided.test(t) && bothSides.test(t))
      requireValue(
        rows.some((r) => r.referencia === 'interior') && rows.some((r) => r.referencia === 'exterior'),
        'Separa las dos referencias, interior y exterior.',
      )
    if (windowModel(code) && !/(antepecho|acumulada|parcial|cadena de cotas)/.test(t) && !fromFloor.test(t))
      requireValue(
        rows.every((r) => ['elemento', 'fabricacion', 'luz'].includes(r.magnitud)),
        'No uses la altura desde piso como dimensión del modelo.',
      )
    if (/\b(?:altura|alto|antepecho)\b/.test(t) || fromFloor.test(t))
      requireValue(axes.includes('vertical'), 'Falta comprobar la altura solicitada.')
    if (/\b(?:ancho|anchura)\b/.test(t))
      requireValue(axes.includes('horizontal'), 'Falta comprobar el ancho solicitado.')
    if (
      requested.includes(code) &&
      /\b(?:medidas?|dimensiones)\b/.test(t) &&
      !/\b(?:ancho|alto|altura|antepecho)\b/.test(t)
    )
      requireValue(
        axes.includes('horizontal') && axes.includes('vertical'),
        'Comprueba ancho y alto por separado para ' + code,
      )
  }
  for (const group of groups.values()) {
    const first = group[0]
    requireValue(
      group.length === evidence.size,
      'Falta la misma magnitud y referencia en una fuente. Separa las caras interiores y exteriores.',
    )
    for (const other of group.slice(1)) {
      for (const k of ['sector', 'etapa', 'desde', 'hasta'] as const)
        requireValue(same(first[k], other[k]), 'No son cotas homólogas. Revisa ' + k + ' antes de comparar.')
      const delta = Math.abs(scalar(first.valor) - scalar(other.valor))
      conflict ||= delta !== 0
      differences.push(
        [
          first.elemento,
          first.eje,
          role[first.magnitud],
          first.referencia.replaceAll('_', ' '),
          '· Diferencia absoluta entre fuentes',
          '|' + first.valor + ' − ' + other.valor + '| =',
          format(delta),
        ].join(' '),
      )
    }
  }
  return { evidence, conflict, differences }
}
