import { displayRevision } from '../lib/revision'
import type { Doc, Finding, Investigation, Issue, Rdi, Source } from '../lib/types'
import { inspectPdf, sampleReading } from './pdf'
import { AnalysisError, compare, differenceText, readDocument } from './research'
import { conflicts, fold, isFrame, kind, openingCode, place } from './topics'

const fixturePlace = place('Torre B, piso 3, departamento 304, baño, ejes B y C')
const openingCriterion = 'Ancho libre horizontal del vano en obra gruesa entre caras interiores'
const frameCriterion = 'Ancho horizontal del marco entre caras exteriores'

function comparableText(text: string) {
  return new Set(
    fold(text)
      .match(/[a-z]{4,}/g)
      ?.filter(
        (w) =>
          !/^(?:piso|departamento|torre|bano|confirmar|para|sobre|depto|obra|consultar|consulta|necesito|pueden|informar|indicar|como|este|esta|debe|definir|cual)$/.test(
            w,
          ),
      ),
  )
}

function findRelated(issue: Issue, issued: Rdi[]) {
  const t = issue.text
  const where = place(issue.location + ' ' + t)
  const target = kind(t)
  const words = comparableText(t)
  return issued.find(({ content: c, state, folio }) => {
    if (state !== 'issued' || !folio) return false
    const record = [c.subject, c.element, c.text, c.question].join(' ')
    const origin = place(c.location + ' ' + c.text)
    if (conflicts(where, origin) || target !== kind(record)) return false
    const id = openingCode(t)
    const other = openingCode(record)
    if (id && other && id !== other) return false
    if (target === 'opening' && isFrame(t) !== isFrame(record)) return false
    if (
      target === 'opening' &&
      /\b(altura|alto|vertical)\b/.test(fold(t)) !== /\b(altura|alto|vertical)\b/.test(fold(record))
    )
      return false
    const element = id && id === other
    const sector = where.unit && where.unit === origin.unit
    if (target === 'opening' || target === 'duct') return element || sector
    const common = [...comparableText(record)].filter((w) => words.has(w))
    return common.length >= 3 || Boolean(target && sector && common.length >= 1)
  })
}

// These labels apply only to the synthetic PDFs with the expected digest.
// The simulated path does not OCR, recognise or trust arbitrary uploads.
export async function simulate(input: Investigation): Promise<Finding> {
  const { issue, docs, issued, crop } = input
  const text = issue.text
  const t = fold(text)
  const k = kind(text)
  const where = place(issue.location + ' ' + text)
  const actions = [
    `Catálogo vigente · ${docs.length} documentos`,
    `Historial consultado · ${issued.length} RDI emitidas`,
  ]
  const sources: Source[] = []
  const selected = crop && docs.find((d) => d.id === crop.docId)
  if (crop && selected) {
    const bytes = await readDocument(input, selected)
    const view = await inspectPdf(bytes, crop.page, crop.rect).catch(() => null)
    if (!view)
      throw new AnalysisError(
        'No se pudo abrir el recorte. Verifica la página y selecciona una región más amplia.',
      )
    actions.push(
      `Recorte humano de ${selected.code} · pág. ${crop.page} · sin interpretación visual en modo simulado`,
    )
    sources.push({
      docId: selected.id,
      code: selected.code,
      rev: selected.rev,
      kind: 'consulted',
      page: crop.page,
      rect: crop.rect,
      note: 'Selección humana. Para interpretar este recorte utiliza Luna.',
    })
  }

  const match = findRelated(issue, issued)
  const knownCode = openingCode(text)
  const unit = where.unit ? ' del departamento ' + where.unit : ''
  const target = (knownCode ? 'vano ' + knownCode : 'vano señalado') + unit
  const question =
    k === 'opening'
      ? isFrame(t)
        ? '¿Qué relación debe considerarse entre el ancho exterior del marco y la luz libre del vano?'
        : /\b(altura|alto|vertical)\b/.test(t)
          ? `¿Qué altura libre corresponde al ${target}?`
          : `¿Qué ancho horizontal libre corresponde al ${target}, medido entre las caras interiores en obra gruesa, y qué documento vigente lo respalda?`
      : k === 'finish'
        ? '¿Qué terminación de piso debe considerarse en el recinto indicado?'
        : k === 'duct'
          ? '¿Qué trazado del ducto debe considerarse en el cruce indicado' + unit + '?'
          : '¿Qué definición técnica corresponde a la observación indicada y en qué antecedente se sustenta?'

  if (match) {
    const details = match.content.location || 'Ubicación no indicada en la emisión'
    const differs = fold(match.content.location) !== fold(issue.location)
    return {
      outcome: 'similar',
      sources,
      actions,
      question,
      pending: 'Confirmar si corresponde al mismo caso y si aún se necesita una definición.',
      summary: `${match.folio} ya consultó por ${match.content.element || match.content.subject} en ${details}. La emisión no acredita que el problema esté resuelto.`,
      match: {
        id: match.id,
        folio: match.folio!,
        description: `${match.content.subject} · ${details}. Coincide la problemática. ${differs ? 'La ubicación se describió con distinto detalle. Verifica que sea el mismo sector.' : 'Misma ubicación declarada. Contrasta la redacción de ambas consultas.'}`,
      },
    }
  }

  function missing(
    pending: string,
    summary = 'Aún no hay antecedentes verificables para esta observación en la biblioteca del ensayo.',
  ): Finding {
    return { outcome: 'missing', sources, actions, pending, summary, question }
  }
  function clear(summary: string): Finding {
    return { outcome: 'clear', sources, actions, pending: '', summary, question }
  }
  if (process.env.RDIF_TEST_FIXTURES !== '1') {
    return missing(
      docs.length
        ? 'Verifica la revisión y la página antes de incluirlas en tu consulta.'
        : 'Agrega un documento de respaldo en Documentación.',
      'Se revisó el historial de esta obra. La lectura automática de los PDF está desactivada. Puedes abrirlos en el visor y continuar manualmente.',
    )
  }
  if (k !== 'opening' && k !== 'finish') {
    return missing(
      !where.unit
        ? '¿En qué torre, piso y recinto se ubica el problema?'
        : '¿Qué plano y revisión muestran el elemento observado?',
    )
  }
  if (conflicts(where, fixturePlace) || (k === 'opening' && knownCode && knownCode !== 'V-01')) {
    return missing(
      '¿Puedes identificar una lámina vigente que corresponda al elemento y al sector indicados?',
      'Las muestras disponibles corresponden a otro elemento o ubicación. No se trasladaron sus datos a este caso.',
    )
  }
  if (k === 'finish' && (!where.room || !where.unit || /\bmuro|pared|cielo/.test(t))) {
    return missing(
      '¿Qué departamento, recinto y superficie necesitas confirmar?',
      'La tabla distingue muros, pisos y recintos. Hace falta delimitar la consulta.',
    )
  }
  if (k === 'opening' && !knownCode && !where.unit && !where.axes && !/a-107|d-108/.test(t)) {
    return missing('¿Cuál es el código del vano o en qué departamento y ejes se encuentra?')
  }
  if (k === 'opening' && /\b(altura|alto|vertical)\b/.test(t))
    return missing(
      '¿Dispones de una sección con la altura libre entre las caras de referencia?',
      'Las lecturas de ancho no acreditan la altura.',
    )
  const onlyBlurred = /\ba-107\b/.test(t) && /\b(solo|solamente|unica|unicamente)\b/.test(t)
  const allowed = k === 'finish' ? ['EETT'] : onlyBlurred ? ['A-107'] : ['A-103', 'E-203', 'A-107', 'D-108']
  const rows = await Promise.all(
    allowed.map(async (code) => {
      const doc = docs.find((d) => d.code === code)
      if (!doc) return
      const sample = await sampleReading(await readDocument(input, doc))
      return { doc, sample }
    }),
  )
  function source(doc: Doc, extra: Omit<Source, 'docId' | 'code' | 'rev'>) {
    const s = { docId: doc.id, code: doc.code, rev: doc.rev, ...extra }
    sources.push(s)
    return s
  }
  const openings: Source[] = []
  let frame: Source | undefined
  let finish: Source | undefined
  for (const row of rows) {
    if (!row) continue
    const { doc, sample } = row
    actions.push(`Archivo revisado · ${doc.code} rev. ${displayRevision(doc.rev)}`)
    if (!sample || sample.rev !== doc.rev || sample.code !== doc.code || sample.page > doc.pages) {
      source(doc, {
        kind: 'discarded',
        page: 1,
        note: 'La huella o la revisión no coincide con el PDF de ensayo. Verifica el original. La simulación no puede interpretar esta copia.',
      })
      continue
    }
    const { page, rect, value } = sample
    const ref = { page, rect, value }
    switch (sample.kind) {
      case 'finish':
        finish = source(doc, {
          ...ref,
          kind: 'used',
          note: `El cuadro de recintos especifica ${value?.toLowerCase()} para el piso del baño del departamento 304.`,
        })
        break
      case 'blurred':
        source(doc, {
          page,
          rect,
          kind: 'discarded',
          note: 'La medida está borrosa. No se pudo comprobar el ancho y se excluyó del cálculo.',
        })
        break
      case 'frame':
        frame = source(doc, {
          page,
          rect,
          criterion: frameCriterion,
          ...(isFrame(text)
            ? { kind: 'used', value, note: `El ancho exterior del marco es ${value}.` }
            : {
                kind: 'consulted',
                note: 'El detalle mide el marco por fuera. No acredita la luz libre del vano.',
              }),
        })
        break
      case 'opening':
        openings.push(
          source(doc, {
            ...ref,
            kind: 'used',
            criterion: openingCriterion,
            note: `${openingCriterion} de V-01 entre ejes B y C, baño del departamento 304 · ${value}.`,
          }),
        )
        break
    }
  }
  if (k === 'finish')
    return finish
      ? clear(finish.note)
      : missing('¿Dispones de un cuadro de recintos vigente con la especificación del piso?')
  if (isFrame(text)) {
    if (!frame || !openings.length)
      return missing('¿Puedes aportar tanto el detalle del marco como el del vano?')
    return clear(
      'El marco se mide entre caras exteriores y la luz libre del vano entre caras interiores de obra gruesa. Son magnitudes distintas. Su diferencia no demostraría una discrepancia.',
    )
  }
  if (openings.length !== 2)
    return missing(
      '¿Puedes adjuntar una copia legible y vigente con el ancho libre entre ambas caras interiores?',
      'No hay dos lecturas verificables y comparables del vano. No se calculó una diferencia.',
    )
  const reading = (source: Source) => ({
    value: source.value!,
    element: 'V-01',
    sector: 'Torre B, piso 3, departamento 304, baño, ejes B y C',
    magnitude: 'ancho libre del vano',
    direction: 'horizontal',
    faces: 'interiores',
    stage: 'obra gruesa',
  })
  const result = compare(reading(openings[0]), reading(openings[1]))
  if (result.difference === undefined)
    return missing('¿Puedes confirmar las referencias de ambas lecturas?', result.reason)
  actions.push('Comparación de unidades, caras de referencia y etapa')
  const summary = `Para V-01 entre los ejes B y C, ${openings[0].code} indica ${openings[0].value} y ${openings[1].code} indica ${openings[1].value}. Ambas miden el ancho libre horizontal entre caras interiores de obra gruesa. ${differenceText(result.difference)}`
  return result.difference === 0
    ? clear(summary)
    : {
        outcome: 'new',
        sources,
        actions,
        summary,
        question,
        pending: 'Definición del ancho libre aplicable por el responsable.',
      }
}
