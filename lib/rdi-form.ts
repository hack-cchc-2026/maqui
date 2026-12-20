import type { Rdi, Role } from './types'
import type { z } from 'zod'
import type { requestFields, followFields, emissionFields } from '../server/form-input'
export type EmissionFields = z.infer<typeof emissionFields>
export type RequestFields = z.infer<typeof requestFields>
export type FollowFields = z.infer<typeof followFields>
export const priorities = ['Alta', 'Media', 'Baja'] as const
export const impacts = ['Costo', 'Plazo', 'Otros'] as const
export const outcomes = ['Cumple', 'No cumple', 'Requiere revisión'] as const
export const requestLabels: Record<keyof RequestFields, string> = {
  company: 'Empresa',
  projectId: 'ID del proyecto',
  contract: 'Nombre del contrato',
  contractId: 'N.º de contrato',
  recipient: 'Dirigida a',
  references: 'Referencias adicionales',
  priority: 'Prioridad',
  required: 'Fecha requerida de respuesta',
  attachments: 'Antecedentes adjuntos',
  pages: 'Páginas adjuntas externas',
  impacts: 'Incidencia',
  impactNote: 'Detalle de incidencia',
}
export const followLabels: Record<keyof FollowFields, string> = {
  answer: 'Respuesta recibida',
  attachments: 'Adjuntos de respuesta',
  pages: 'Páginas adjuntas',
  responder: 'Nombre de quien responde',
  position: 'Cargo de quien responde',
  date: 'Fecha de respuesta',
  signature: 'Referencia de firma',
  outcome: 'Evaluación',
  reviewer: 'Responsable de evaluación',
  reviewDate: 'Fecha de evaluación',
  review: 'Observaciones de revisión',
  newRdi: 'Genera nueva RDI',
  modifies: 'Modifica la obra',
  distribution: 'Distribución',
}
export function describeForm(form: RequestFields | undefined) {
  return (Object.keys(requestLabels) as (keyof RequestFields)[])
    .flatMap((k) => {
      if (k === 'contract' || k === 'contractId') return []
      const v = form?.[k]
      return v?.length ? [requestLabels[k] + ' · ' + (Array.isArray(v) ? v.join(', ') : v)] : []
    })
    .join('\n')
}
// Administrative metadata belongs to the issuance event, not to the signed draft.
export function issuer(r: Rdi) {
  return (
    r.events.findLast((e) => e.action === 'Emisión' && e.by.role === 'admin')?.by ??
    r.signatures.findLast((e) => e.by.role === 'admin' && e.version === r.version)?.by ??
    (r.author.role === 'admin' ? r.author : undefined)
  )
}

export function issuedForm(r: Rdi): RequestFields {
  const final = r.events.findLast((e) => e.action === 'Emisión')?.emission
  return final
    ? { ...r.content.form, priority: final.priority, required: final.required }
    : (r.content.form ?? {})
}

export function followEvent(r: Rdi) {
  return r.events.findLast((e) => e.follow)
}
export const canFollow = (role: Role) => role === 'admin' || role === 'office'
export const dateOnly = (s?: string) => (s ? s.split('-').reverse().join('-') : '')
