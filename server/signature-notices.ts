import type { Query, Scope } from './db'
import type { Rdi, Role } from '../lib/types'
import { responsible } from './workflow'

type Target = 'office' | 'admin' | 'returned'
type Job = { id: string; attempts: number }
type Envelope = {
  id: string
  siteId: string
  site: string
  email: string
  target: Target
  ordinal: number
  actorRole: Role
  rdiId: string
  version: number
  subject: string
  actor: string
}
export type Notice = Envelope &
  (
    | { kind: 'Firma' | 'Derivación a Oficina Técnica' | 'Devolución' }
    | { kind: 'Emisión'; folio: string; pdf: Uint8Array; sha256: string }
  )
type Run = <T>(work: (q: Query) => Promise<T>) => Promise<T>
export type Delivery = 'accepted' | 'retry' | 'rejected'
export type Send = (notice: Notice) => Promise<Delivery>

// The event ordinal distinguishes an issued PDF from an earlier signature notice.
// Only the administrator who issued the document receives the immutable copy.
export async function queueIssuedPdf(ctx: Scope, next: Rdi) {
  const event = next.events.at(-1)
  if (
    next.state !== 'issued' ||
    event?.action !== 'Emisión' ||
    event.by.role !== 'admin' ||
    ctx.user.id !== event.by.id ||
    !ctx.user.email
  )
    return
  await enqueue(ctx, next, ctx.user.id, 'admin')
}

async function enqueue(ctx: Scope, next: Rdi, recipient: string, target: Target) {
  await ctx.q(
    `insert into rdif.signature_notices(id,site_id,rdi_id,ordinal,recipient,target)
     values($1,$2,$3,$4,$5,$6) on conflict do nothing`,
    [crypto.randomUUID(), ctx.site.id, next.id, next.events.length - 1, recipient, target],
  )
}

// Called inside the transaction that inserted the assignment event. A duplicate
// command returns before persist(), and a rollback also drops the queue rows.
export async function queueTaskNotice(ctx: Scope, next: Rdi) {
  const event = next.events.at(-1)
  const target = next.state
  if (!event || event.by.id !== ctx.user.id || event.version !== next.version) return
  if (target !== 'office' && target !== 'admin' && target !== 'returned') return
  const assigned =
    (event.action === 'Firma' &&
      ((event.by.role === 'field' && target === 'office') ||
        (event.by.role === 'office' && target === 'admin'))) ||
    (event.action === 'Derivación a Oficina Técnica' && event.by.role === 'admin' && target === 'office') ||
    (event.action === 'Devolución' && (target === 'returned' || target === 'office'))
  if (!assigned) return

  for (const member of ctx.members) {
    if (
      !member.email ||
      member.id === event.by.id ||
      !responsible(next, member) ||
      next.signatures.some((s) => s.by.id === member.id)
    )
      continue
    await enqueue(ctx, next, member.id, target)
  }
}

// Lease one job at a time. Recheck access, address, state and signed version
// immediately before dispatch, never across the network call.
async function claim(q: Query) {
  const [job] = await q<Job>(
    `update rdif.signature_notices set attempts=attempts+1,available_at=now()+interval '1 minute'
     where id=(select id from rdif.signature_notices where available_at <= now()
       order by available_at,id limit 1 for update skip locked)
     returning id,attempts`,
  )
  if (!job) return
  const [notice] = await q<Notice>(
    `select n.id,n.site_id as "siteId",s.name as site,a.email,n.target,
       n.rdi_id as "rdiId",e.version,n.ordinal,v.content->>'subject' as subject,
       e.snapshot->'by'->>'name' as actor,e.snapshot->'by'->>'role' as "actorRole",
       e.snapshot->>'action' as kind,r.folio,f.bytes as pdf,f.sha256
     from rdif.signature_notices n
     join rdif.sites s on s.id=n.site_id
     join rdif.members m on m.site_id=n.site_id and m.id=n.recipient and m.active
     join rdif.accounts a on a.id=m.id
     join rdif.rdis r on r.site_id=n.site_id and r.id=n.rdi_id
     join rdif.events origin on origin.site_id=r.site_id and origin.rdi_id=r.id and origin.ordinal=0
     join rdif.events e on e.site_id=n.site_id and e.rdi_id=n.rdi_id and e.ordinal=n.ordinal
       and e.version=r.version
     left join rdif.files f on f.site_id=r.site_id and f.id=r.pdf_id
     join rdif.versions v on v.site_id=e.site_id and v.rdi_id=e.rdi_id and v.version=e.version
     where n.id=$1 and n.created_at > now()-interval '12 hours'
       and ((r.state=n.target and e.member_id<>m.id
         and ((n.target='returned' and e.snapshot->>'action'='Devolución'
                and m.id=origin.member_id and m.role=origin.snapshot->'by'->>'role')
           or (n.target='office' and m.role='office' and m.id<>origin.member_id
                and e.snapshot->>'action' in ('Firma','Derivación a Oficina Técnica','Devolución'))
           or (n.target='admin' and m.role='admin' and e.snapshot->>'action'='Firma'))
         and not exists (select 1 from rdif.events later where later.site_id=e.site_id
           and later.rdi_id=e.rdi_id and later.ordinal>e.ordinal
           and later.snapshot->>'action' in ('Firma','Derivación a Oficina Técnica','Devolución')))
         or ($2 and e.snapshot->>'action'='Emisión' and r.state='issued' and n.target='admin' and m.role='admin'
             and e.member_id=m.id and e.snapshot->'by'->>'role'='admin'
             and e.snapshot->'by'->>'email'=a.email and f.bytes is not null))`,
    [job.id, process.env.RDIF_ISSUE_EMAIL === '1'],
  )
  return { job, notice }
}

const retrySeconds = [30, 120, 600, 1800]
export async function drainNotices(run: Run, send: Send) {
  // Bound each pass and keep request handlers free while the provider answers.
  for (let i = 0; i < 20; i++) {
    const entry = await run(claim)
    if (!entry) return
    const { job, notice } = entry
    const status =
      notice && job.attempts <= retrySeconds.length + 1
        ? await send(notice).catch(() => 'retry' as const)
        : undefined
    const delay = retrySeconds[job.attempts - 1]
    if (status === 'retry' && delay) {
      await run((q) =>
        q(
          `update rdif.signature_notices set available_at=now()+$3::int*interval '1 second'
        where id=$1 and attempts=$2`,
          [job.id, job.attempts, delay],
        ),
      )
    } else {
      if (status === 'rejected' || status === 'retry') console.warn('RDI Facil · correo no entregado', job.id)
      await run((q) =>
        q('delete from rdif.signature_notices where id=$1 and attempts=$2', [job.id, job.attempts]),
      )
    }
  }
}

export function startNotices(run: Run, send: Send) {
  let active = false
  let requested = false
  let stopped = false
  const wake = () => {
    if (stopped) return
    if (active) {
      requested = true
      return
    }
    active = true
    requested = false
    void drainNotices(run, send)
      .catch(() => console.warn('RDI Facil · no se pudo procesar la cola de correos'))
      .finally(() => {
        active = false
        if (requested) wake()
      })
  }
  const timer = setInterval(wake, 30_000)
  timer.unref()
  wake()
  return {
    wake,
    stop: () => {
      stopped = true
      clearInterval(timer)
    },
  }
}
