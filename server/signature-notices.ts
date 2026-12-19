import type { Query, Scope } from './db'
import type { Rdi } from '../lib/types'
import { responsible } from './workflow'

type Role = 'office' | 'admin'
type Job = { id: string; attempts: number; target: Role }
export type Notice = {
  id: string
  siteId: string
  site: string
  email: string
  target: Role
  rdiId: string
  version: number
  subject: string
  signer: string
}
type Run = <T>(work: (q: Query) => Promise<T>) => Promise<T>
export type Delivery = 'accepted' | 'retry' | 'rejected'
export type Send = (notice: Notice) => Promise<Delivery>

// Called inside the transaction that inserted the signature event. A duplicate
// command returns before persist(), and a rollback also drops the queue rows.
export async function queueSignature(ctx: Scope, next: Rdi) {
  const event = next.events.at(-1)
  const target = next.state
  if (
    event?.action !== 'Firma' ||
    !(
      (event.by.role === 'field' && target === 'office') ||
      (event.by.role === 'office' && target === 'admin')
    )
  )
    return

  for (const member of ctx.members) {
    if (!member.email || !responsible(next, member) || next.signatures.some((s) => s.by.id === member.id))
      continue
    await ctx.q(
      `insert into rdif.signature_notices(id,site_id,rdi_id,ordinal,recipient,target)
       values($1,$2,$3,$4,$5,$6) on conflict do nothing`,
      [crypto.randomUUID(), ctx.site.id, next.id, next.events.length - 1, member.id, target],
    )
  }
}

// Lease one job at a time. Recheck access, address, state and signed version
// immediately before dispatch, never across the network call.
async function claim(q: Query) {
  const [job] = await q<Job>(
    `update rdif.signature_notices set attempts=attempts+1,available_at=now()+interval '1 minute'
     where id=(select id from rdif.signature_notices where available_at <= now()
       order by available_at,id limit 1 for update skip locked)
     returning id,target,attempts`,
  )
  if (!job) return
  const [notice] = await q<Notice>(
    `select n.id,n.site_id as "siteId",s.name as site,a.email,n.target,
       n.rdi_id as "rdiId",e.version,v.content->>'subject' as subject,e.snapshot->'by'->>'name' as signer
     from rdif.signature_notices n
     join rdif.sites s on s.id=n.site_id
     join rdif.members m on m.site_id=n.site_id and m.id=n.recipient and m.active and m.role=n.target
     join rdif.accounts a on a.id=m.id
     join rdif.rdis r on r.site_id=n.site_id and r.id=n.rdi_id and r.state=n.target
     join rdif.events e on e.site_id=n.site_id and e.rdi_id=n.rdi_id and e.ordinal=n.ordinal
       and e.version=r.version and e.member_id<>m.id and e.snapshot->>'action'='Firma'
     join rdif.versions v on v.site_id=e.site_id and v.rdi_id=e.rdi_id and v.version=e.version
     where n.id=$1 and n.created_at > now()-interval '12 hours'`,
    [job.id],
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
      if (status === 'rejected' || status === 'retry')
        console.warn('RDI Facil · aviso de firma no entregado', job.id)
      await run((q) =>
        q('delete from rdif.signature_notices where id=$1 and attempts=$2', [job.id, job.attempts]),
      )
    }
  }
}

export function startNotices(run: Run, send: Send) {
  let active = false
  const wake = () => {
    if (active) return
    active = true
    void drainNotices(run, send)
      .catch(() => console.warn('RDI Facil · no se pudo procesar la cola de firmas'))
      .finally(() => {
        active = false
      })
  }
  const timer = setInterval(wake, 30_000)
  timer.unref()
  wake()
  return { wake, stop: () => clearInterval(timer) }
}
