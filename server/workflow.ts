import { emissionFields } from './form-input'
import { displayRevision } from '../lib/revision'
import { isDeepStrictEqual } from 'node:util'
import type { Content, Doc, Event, Issue, Member, Rdi, Role, State, Source, Crop } from '../lib/types'
import { canCloseRdi, canReturnRdi, needsReferral, officePrepares } from '../lib/types'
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
      return user.role === 'office' && r.author.id !== user.id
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
  allowed(issue.authorId === author.id)
  const content: Content = {
    text: issue.text,
    location: issue.location,
    element: issue.element,
    // Generic topics use the beginning of the observation as a list label.
    // A draft needs a separate matter supplied by Luna or its author.
    subject: issue.subject === issue.text.replace(/\s+/g, ' ').slice(0, 110) ? '' : issue.subject,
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
  const round = events.slice(
    events.findLastIndex((e) => e.action === 'Devolución' || e.action === 'Revisión reiniciada') + 1,
  )
  const lastEdit = round.findLastIndex((e) => e.action === 'Edición')
  return round.filter(
    (e, i) => e.action === 'Firma' && (e.by.role !== 'admin' || (i > lastEdit && state !== 'admin')),
  )
}

// Index identifies a specific reading even if a page has several citations.
// Clients supply geometry only. Never accept replacement technical facts.
export function withCrop(sources: Source[], input: Crop & { index: number }) {
  const s = sources[input.index]
  ensure(
    s && s.kind === 'used' && !s.precedence && s.docId === input.docId && s.page === input.page,
    'La selección debe corresponder a la página de una evidencia utilizada.',
    422,
  )
  return sources.map((source, i) => (i === input.index ? { ...source, manualRect: input.rect } : source))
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
  const fromAdmin = r.author.role === 'admin'
  function checkOffice() {
    if (fromAdmin)
      ensure(
        r.signatures.some(
          (s) =>
            s.by.role === 'office' && s.by.id !== by.id && s.by.id !== r.author.id && s.version === version,
        ),
        'Esta versión requiere la firma independiente de Oficina Técnica.',
      )
  }
  const next = structuredClone(r)
  let ack: Acknowledgement | undefined
  function log(action: string, reason?: string) {
    const e = event(by, next.version, action, reason)
    next.events.push(e)
    next.updatedAt = e.at
  }

  function edit(c: Content, reason?: string) {
    next.content = c
    next.versions.push(c)
    next.version++
    log('Edición', reason)
    // Guardar en Oficina nunca adelanta la etapa. Solo su firma deriva a Administración.
    if (reviewer && by.role === 'admin') {
      next.state = fromAdmin ? 'draft' : 'admin'
      if (fromAdmin) log('Revisión reiniciada', 'La nueva versión requiere otra revisión de Oficina Técnica.')
    }
  }
  if (a === 'save' || a === 'cropDraft')
    allowed(!reviewer || officePrepares(r) || (by.role === 'admin' && policy.allowAdminEdit))
  switch (input.action) {
    case 'forward':
      allowed(needsReferral(r) && by.role === 'admin')
      ensure(
        state !== 'returned' || r.events.findLast((e) => e.action === 'Devolución')?.version !== version,
        'Guarda la corrección antes de volver a derivar.',
      )
      next.state = 'office'
      log('Derivación a Oficina Técnica')
      break
    case 'cropDraft': {
      const sources = withCrop(r.content.sources, input)
      if (isDeepStrictEqual(sources, r.content.sources)) return null
      const s = sources[input.index]
      edit({ ...r.content, sources }, 'Recorte manual de ' + s.code + ' · pág. ' + s.page)
      break
    }
    case 'save': {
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
      // Keep a verified proposal and its precedence citations together. A
      // professional can still remove all evidence to return to manual drafting.
      if (c.sources.length && valid.some((s) => s.precedence)) {
        const bundles = [issue.finding?.sources, r.content.sources]
        ensure(
          bundles.some(
            (group) =>
              group &&
              isDeepStrictEqual(
                c.sources,
                group.filter((s) => s.kind === 'used'),
              ),
          ),
          'Conserva las referencias de prelación junto con los respaldos de la propuesta.',
          422,
        )
      }
      edit(c)
      break
    }
    case 'return':
      allowed(canReturnRdi(state))
      next.state = fromAdmin && by.role === 'admin' ? 'office' : 'returned'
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
          r.alerts
            .map(
              (p) =>
                p.cited.code +
                ' rev. ' +
                displayRevision(p.cited.rev) +
                ' → ' +
                displayRevision(p.current.rev),
            )
            .join(', '),
      )
      break
    case 'close':
      allowed(canCloseRdi(state))
      next.state = 'closed'
      log('Cierre', input.reason)
      break
    case 'sign': {
      const target = signatures[state]?.[by.role]
      allowed(target)
      if (by.role === 'admin') checkOffice()
      ensure(
        !r.signatures.some((s) => s.by.id === by.id && s.by.role !== by.role),
        'Ya firmaste esta ronda con otro cargo. Debe revisar otra persona.',
        403,
      )
      ensure(
        (state !== 'returned' && !officePrepares(r)) ||
          r.events.findLast((e) => e.action === 'Devolución')?.version !== version,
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
      checkOffice()
      ensure(
        folio && r.signatures.some((e) => e.by.role === 'admin' && e.version === version),
        'Falta la firma final de esta versión.',
      )
      ensure(!r.alerts.length, 'Cambió una fuente. Compara las revisiones antes de emitir.')
      ensure(
        emissionFields.safeParse(input.emission).success,
        'Completa la prioridad y la fecha requerida de respuesta.',
        422,
      )
      next.state = 'issued'
      next.folio = folio
      log('Emisión')
      next.events.at(-1)!.emission = {
        ...input.emission,
        ...(r.additionalPrecedence && { precedence: r.additionalPrecedence }),
      }
      next.issuedAt = next.updatedAt
      break
  }
  next.signatures = activeSignatures(next.events, next.state)
  return { next, ack }
}
