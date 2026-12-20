import { MAX_DOCUMENT_BYTES } from '../lib/document-limits'
import { displayRevision } from '../lib/revision'
import type { Doc, Investigation } from '../lib/types'
import { fold } from './topics'

// Only expose these authored messages to the browser. SDK errors, database
// exceptions, the model transcript and provider responses never leave here.
export class AnalysisError extends Error {}

export function scope(input: Investigation): Investigation {
  const docs = input.docs.filter((doc) => doc.current)
  const issued = input.issued.filter((rdi) => rdi.state === 'issued' && rdi.folio)
  if (input.issue.closed) throw new AnalysisError('El caso ya está cerrado.')
  const crop = input.crop
  if (crop) {
    const doc = docs.find((d) => d.id === crop.docId)
    const [x, y, w, h] = crop.rect
    if (
      !doc ||
      !Number.isInteger(crop.page) ||
      crop.page < 1 ||
      crop.page > doc.pages ||
      !crop.rect.every(Number.isFinite) ||
      x < 0 ||
      y < 0 ||
      w <= 0 ||
      h <= 0 ||
      x + w > 1.000001 ||
      y + h > 1.000001
    )
      throw new AnalysisError(
        'El recorte no corresponde a una página vigente. Abre la revisión actual y selecciona el sector otra vez.',
      )
  }
  return { ...input, docs, issued }
}

export async function readDocument(input: Investigation, doc: Doc) {
  const bytes = await input.read(doc.id).catch(() => null)
  if (!bytes || bytes.length < 5)
    throw new AnalysisError(
      `No se pudo recuperar el archivo de ${doc.code}, rev. ${displayRevision(doc.rev)}. Verifica el acceso y reintenta.`,
    )
  if (bytes.length > MAX_DOCUMENT_BYTES)
    throw new AnalysisError('El PDF supera el límite de 16 MiB. Adjunta una copia de menor tamaño.')
  return bytes
}

export type Measurement = {
  value: string
  element: string
  sector: string
  magnitude: string
  direction: string
  faces: string
  stage: string
}
const checks = {
  element: 'elemento',
  sector: 'ubicación y ejes',
  magnitude: 'magnitud',
  direction: 'dirección',
  faces: 'caras de referencia',
  stage: 'etapa de obra',
} as const

// Convert the decimal string to an integer number of micrometres so
// equality and differences never rely on tolerances or binary rounding.
function micrometres(original: string) {
  const match = fold(original.trim()).match(/^(\d{1,3}(?:\.\d{3})+|\d{1,9})(?:,(\d{1,6}))?\s*(mm|cm|m)$/)
  if (!match) return
  const [, whole, frac = '', unit] = match
  if (
    (whole.includes('.') && (unit !== 'mm' || whole.startsWith('0'))) ||
    (frac.length === 3 && unit !== 'm' && whole !== '0')
  )
    return
  const precision = unit === 'mm' ? 3 : unit === 'cm' ? 4 : 6
  if (frac.length > precision) return
  const n = Number(whole.replaceAll('.', '') + frac.padEnd(precision, '0'))
  return Number.isSafeInteger(n) && n > 0 ? n : undefined
}
export function compare(a: Measurement, b: Measurement) {
  for (const key of Object.keys(checks) as (keyof typeof checks)[]) {
    const values = [a, b].map((x) => fold(x[key].trim()).replace(/\s+/g, ' '))
    if (
      values.some(
        (v) =>
          !v ||
          /^(?:-|no consta|no aplica|sin dato|desconocid[ao]|inciert[ao]|n\/a|indeterminad[ao]|no (?:indicado|visible|legible))$/.test(
            v,
          ),
      )
    )
      return { reason: 'Falta verificar ' + checks[key] + '.' }
    if (values[0] !== values[1]) return { reason: 'Las lecturas difieren en ' + checks[key] + '.' }
  }
  const left = micrometres(a.value)
  const right = micrometres(b.value)
  if (!left || !right) return { reason: 'Confirma la unidad y el separador decimal de cada lectura.' }
  return { difference: Math.abs(left - right) / 1000 }
}

export function differenceText(difference: number) {
  return difference === 0
    ? 'Las medidas son equivalentes.'
    : `La diferencia es de ${difference.toLocaleString('es-CL', { maximumFractionDigits: 3 })} mm.`
}
