import { isDeepStrictEqual } from 'node:util'
import type { Content, Doc, Event, Issue, Member, Rdi, Role, State } from '../lib/types'
import { allowed, ensure, type Action } from './input'

/** Las demás etapas no habilitan una firma. */
const signatures: Partial<Record<State, Partial<Record<Role, State>>>> = {
  draft: { field: 'office', office: 'admin' },
  returned: { field: 'office', office: 'admin' },
  office: { office: 'admin' },
  admin: { admin: 'approved' },
}
export const policy = { allowAdminEdit: true }

export function responsible(r: Rdi, user: Member) {
  switch (r.state) {
    case 'draft':
    case 'returned':
      return user.id === r.author.id && user.role === r.author.role
    case 'office':
      return user.role === 'office'
    case 'admin':
    case 'approved':
      return user.role === 'admin'
    default:
      return false
  }
}
export type Acknowledgement = Record<string, string>

export function alerts(content: Content, docs: Doc[], ack: Acknowledgement = {}): Rdi['alerts'] {
  const result: Rdi['alerts'] = []
  for (const id of new Set(content.sources.map((s) => s.docId))) {
    const cited = docs.find((d) => d.id === id)
    const current = cited && docs.find((d) => d.code === cited.code && d.current)
    ensure(cited && current, 'No se pudo verificar la vigencia de una fuente. Revisa la documentación.')
    if (cited.id !== current.id && ack[cited.id] !== current.id) result.push({ cited, current })
  }
  return result
}

export function event(by: Member, version: number, action: string, reason?: string): Event {
  return { by, version, action, at: new Date().toISOString(), ...(reason ? { reason } : {}) }
}
export function draft(issue: Issue, author: Member): Rdi {
  allowed(author.role !== 'admin' && issue.authorId === author.id)
  const content: Content = {
    text: issue.text,
    location: issue.location,
    element: issue.element,
    subject: issue.subject,
    disciplines: issue.disciplines,
    background: '',
    question: '',
    pending: 'Antecedentes por verificar.',
    sources: [],
  }
  const first = event(author, 1, 'Creación')
  return {
    id: crypto.randomUUID(),
    issueId: issue.id,
    author,
    state: 'draft',
    version: 1,
    content,
    versions: [content],
    signatures: [],
    events: [first],
    updatedAt: first.at,
    alerts: [],
  }
}

// Una firma válida siempre apunta a la versión revisada, aunque otra persona edite después.
export function activeSignatures(events: Event[], state: State) {
  const round = events.slice(events.findLastIndex((e) => e.action === 'Devolución') + 1)
  const lastEdit = round.findLastIndex((e) => e.action === 'Edición')
  return round.filter(
    (e, i) => e.action === 'Firma' && (e.by.role !== 'admin' || (i > lastEdit && state !== 'admin')),
  )
}

/** Transición pura. Los llamadores aún deben confirmar la vigencia bajo el bloqueo de la obra. */
export function advance(r: Rdi, by: Member, input: Action, issue: Issue, folio?: string) {
  const a = input.action
  const { state, version } = r
  if (a === 'issue' && state === 'issued' && by.role === 'admin' && input.version === version) return null
  if (
    a === 'sign' &&
    r.signatures.some((s) => s.by.id === by.id && s.by.role === by.role && s.version === input.version)
  )
    return null
  ensure(
    version === input.version && state === input.state,
    'Cambió la versión o la etapa. Actualiza la ficha antes de continuar.',
  )
  allowed(responsible(r, by))
  const reviewer = state === 'office' || state === 'admin' || state === 'approved'
  const next = structuredClone(r)
  let ack: Acknowledgement | undefined
  function log(action: string, reason?: string) {
    const e = event(by, next.version, action, reason)
    next.events.push(e)
    next.updatedAt = e.at
  }

  switch (input.action) {
    case 'save': {
      allowed(!reviewer || (by.role === 'admin' && policy.allowAdminEdit))
      const c = input.content
      if (isDeepStrictEqual(c, r.content)) return null
      const valid = [...(issue.finding?.sources ?? []), ...r.content.sources].filter((s) => s.kind === 'used')
      ensure(
        c.sources.every((s) => valid.some((v) => isDeepStrictEqual(s, v))),
        'Solo se admiten respaldos verificados de esta problemática.',
        422,
      )
      ensure(
        new Set(c.sources.map((s) => [s.docId, s.page, s.note].join('\u0000'))).size === c.sources.length,
        'Hay respaldos repetidos.',
        422,
      )
      next.content = c
      next.versions.push(c)
      next.version++
      if (reviewer) next.state = 'admin'
      log('Edición')
      break
    }
    case 'return':
      allowed(reviewer)
      next.state = 'returned'
      log('Devolución', input.reason)
      break
    case 'justify':
      ensure(
        r.alerts.length &&
          isDeepStrictEqual(
            [...new Set(input.currentIds)].sort(),
            [...new Set(r.alerts.map((p) => p.current.id))].sort(),
          ),
        'Cambió la revisión. Vuelve a comparar los planos.',
      )
      ack = Object.fromEntries(r.alerts.map((p) => [p.cited.id, p.current.id]))
      log(
        'Justificación',
        input.reason +
          ' · ' +
          r.alerts.map((p) => p.cited.code + ' rev. ' + p.cited.rev + ' → ' + p.current.rev).join(', '),
      )
      break
    case 'close':
      next.state = 'closed'
      log('Cierre', input.reason)
      break
    case 'sign': {
      const target = signatures[state]?.[by.role]
      allowed(target)
      ensure(
        !r.signatures.some((s) => s.by.id === by.id && s.by.role !== by.role),
        'Ya firmaste esta ronda con otro cargo. Debe revisar otra persona.',
        403,
      )
      ensure(
        state !== 'returned' || r.events.findLast((e) => e.action === 'Devolución')?.version !== version,
        'Guarda la corrección antes de volver a firmar.',
      )
      ensure(
        r.content.subject.trim() && r.content.text.trim() && r.content.question.trim(),
        'Completa el asunto, la observación y la consulta formal antes de firmar.',
        422,
      )
      ensure(!r.alerts.length, 'Cambió una fuente. Compara las revisiones antes de firmar.')
      next.state = target
      log('Firma')
      break
    }
    case 'issue':
      allowed(state === 'approved' && by.role === 'admin')
      ensure(
        folio && r.signatures.some((e) => e.by.role === 'admin' && e.version === version),
        'Falta la firma final de esta versión.',
      )
      ensure(!r.alerts.length, 'Cambió una fuente. Compara las revisiones antes de emitir.')
      next.state = 'issued'
      next.folio = folio
      log('Emisión')
      next.issuedAt = next.updatedAt
      break
  }
  next.signatures = activeSignatures(next.events, next.state)
  return { next, ack }
}
