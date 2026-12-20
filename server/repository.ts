import { matchingPrecedence, documentSources } from '../lib/precedence'
import { requiresHeight } from './vertical'
import { availableReview } from './verification-retry'
import { activeTemplate } from './templates'
import type {
  ClosedRecord,
  PendingMember,
  Content,
  Doc,
  Event,
  Issue,
  Rdi,
  Topic,
  Workspace,
} from '../lib/types'
import { demo, examples, hash, sendsIssuedPdf, type Query, type Scope } from './db'
import { activeSignatures, alerts, type Acknowledgement } from './workflow'

type Aggregate = Pick<Rdi, 'id' | 'state' | 'version' | 'versions' | 'issueId'> & {
  folio: string | null
  issuedAt: Date | null
  updatedAt: Date
  timeline: { e: Event; ack?: Acknowledgement }[]
}
export async function documents({ q, site }: Scope) {
  return q<Doc>(
    `select id,code,rev,title,type,discipline,pages,current from rdif.revisions
    where site_id=$1 order by code,current desc,rev desc`,
    [site.id],
  )
}
export function acceptedRevisions(timeline: Aggregate['timeline'], version: number) {
  return Object.assign({}, ...timeline.filter((t) => t.e.version === version && t.ack).map((t) => t.ack))
}

export function analysisSettings(): Pick<Workspace, 'ai' | 'model'> {
  return {
    ai: process.env.RDIF_AI === 'openai' ? 'openai' : 'demo',
    model: process.env.OPENAI_MODEL || 'gpt-6-luna',
  }
}

export async function workspace(ctx: Scope): Promise<Workspace> {
  const { q, site, sites, user, members } = ctx
  const docs = await documents(ctx)
  const rows = await q<{
    id: string
    authorId: string
    topic: Topic
    finding: Issue['finding']
    closed: boolean
  }>(
    `
    select id,author_id as "authorId",topic,finding,closed from rdif.issues i
    where site_id=$1 and (author_id=$2 or exists(select from rdif.rdis r where r.site_id=i.site_id and r.issue_id=i.id))
    order by created_at desc,ordinal`,
    [site.id, user.id],
  )
  const issues = rows.map(({ topic, finding, ...r }) => ({ ...topic, ...r, ...(finding ? { finding } : {}) }))
  const data = await q<Aggregate>(
    `select id,issue_id as "issueId",state,version,folio,
    updated_at as "updatedAt",issued_at as "issuedAt",
    (select jsonb_agg(content order by v.version) from rdif.versions v where v.site_id=r.site_id and v.rdi_id=r.id) as versions,
    (select jsonb_agg(jsonb_build_object('e',snapshot,'ack',acknowledged) order by ordinal)
      from rdif.events e where e.site_id=r.site_id and e.rdi_id=r.id) as timeline
    from rdif.rdis r where site_id=$1 order by updated_at desc`,
    [site.id],
  )
  // Never silently reuse an old height verdict that predates axis verification.
  // This only changes the read model for open investigations without a draft.
  const linked = new Set(data.map((r) => r.issueId))
  const plans = new Set(docs.filter((d) => /plano|lámina|lamina/i.test(d.type)).map((d) => d.id))
  for (const issue of issues) {
    const f = issue.finding
    if (f && f.outcome === 'review') {
      // Retry availability is never trusted from persisted or client data.
      delete f.retryUntil
      const until = availableReview(site.id, user, issue, docs)
      if (until) f.retryUntil = until
    }
    if (
      !f?.verified ||
      f.heightChecked ||
      issue.closed ||
      linked.has(issue.id) ||
      !requiresHeight(issue.text)
    )
      continue
    if (!f.sources.some((s) => s.kind === 'used' && plans.has(s.docId))) continue
    issue.finding = {
      outcome: 'review',
      subject: 'Altura por comprobar',
      summary:
        'La investigación anterior se hizo antes de incorporar la comprobación del eje y los extremos de las cotas.',
      question: '',
      pending: 'Pulsa «Volver a investigar» para verificar el corte o la elevación antes de preparar la RDI.',
      sources: f.sources.map(({ docId, code, rev, page }) => ({
        docId,
        code,
        rev,
        page,
        kind: 'consulted',
        note: 'Referencia anterior pendiente de verificación.',
      })),
      actions: [],
    }
  }
  const findings = new Map(issues.map((i) => [i.id, i.finding]))
  const rdis = data.map(({ timeline, updatedAt, issuedAt, folio, ...r }) => {
    const events = timeline.map((t) => t.e)
    const content = r.versions[r.version - 1]
    const ack = acceptedRevisions(timeline, r.version)
    const additionalPrecedence =
      r.state === 'issued'
        ? events.findLast((e) => e.action === 'Emisión')?.emission?.precedence
        : r.state === 'closed'
          ? undefined
          : matchingPrecedence(content.sources, findings.get(r.issueId))
    return {
      ...r,
      content,
      ...(additionalPrecedence && { additionalPrecedence }),
      events,
      author: events[0].by,
      updatedAt: updatedAt.toISOString(),
      signatures: activeSignatures(events, r.state),
      ...(folio && issuedAt ? { folio, issuedAt: issuedAt.toISOString() } : {}),
      alerts:
        r.state === 'issued' || r.state === 'closed'
          ? []
          : alerts({ ...content, sources: documentSources({ content, additionalPrecedence }) }, docs, ack),
    }
  })
  // Other members' standalone observations remain private. Administration
  // only needs the author, creation date and referenced revisions to manage them.
  let closedRecords: ClosedRecord[] | undefined
  if (user.role === 'admin' && !ctx.storage) {
    const standalone = await q<{ id: string; author: string; created: Date; revisions: string[] }>(
      `select i.id,m.name as author,i.created_at as created,
        array(select distinct s->>'docId' from jsonb_array_elements(i.finding->'sources') s) as revisions
       from rdif.issues i join rdif.members m on m.site_id=i.site_id and m.id=i.author_id
       where i.site_id=$1 and i.closed and i.research_id is null
       and not exists(select 1 from rdif.rdis r where r.site_id=i.site_id and r.issue_id=i.id)
       order by i.created_at desc`,
      [site.id],
    )
    const byId = new Map(issues.map((i) => [i.id, i]))
    closedRecords = standalone.map((i) => ({
      issueId: i.id,
      rdiId: null,
      version: null,
      subject: byId.get(i.id)?.subject || 'Investigación sin borrador',
      author: i.author,
      date: i.created.toISOString(),
      revisions: i.revisions,
    }))
    for (const r of rdis) {
      const issue = byId.get(r.issueId)
      if (r.state !== 'closed' || !issue?.closed) continue
      closedRecords.push({
        issueId: issue.id,
        rdiId: r.id,
        version: r.version,
        subject: r.content.subject || 'RDI sin asunto',
        author: r.author.name,
        date: r.updatedAt,
        revisions: [
          ...new Set(
            [...r.versions.flatMap((v) => v.sources), ...(issue.finding?.sources ?? [])].map((s) => s.docId),
          ),
        ],
      })
    }
  }
  return {
    closedRecords,
    template: await activeTemplate(ctx),
    user,
    site,
    sites,
    members,
    pending:
      ctx.account && user.role === 'admin'
        ? await q<PendingMember>(
            'select email,role,can_upload as "canUpload" from rdif.pending_members where site_id=$1 order by email',
            [site.id],
          )
        : undefined,
    docs,
    issues,
    rdis,
    mode: ctx.account ? 'account' : demo() ? 'demo' : 'supabase',
    account: ctx.account,
    issueEmail: !!ctx.account && user.role === 'admin' && !!user.email && sendsIssuedPdf(),
    examples: examples(),
    ...analysisSettings(),
  }
}

export async function insertTopic(
  q: Query,
  site: string,
  author: string,
  request: string,
  ordinal: number,
  raw: string,
  topic: Topic,
): Promise<Issue> {
  const id = crypto.randomUUID()
  await q(
    `insert into rdif.issues(site_id,id,author_id,request_id,ordinal,input_hash,topic)
    values ($1,$2,$3,$4,$5,$6,$7::text::jsonb)`,
    [site, id, author, request, ordinal, hash(raw), JSON.stringify(topic)],
  )
  return { ...topic, id, authorId: author }
}

async function insertVersion(q: Query, site: string, id: string, version: number, content: Content) {
  await q('insert into rdif.versions(site_id,rdi_id,version,content) values ($1,$2,$3,$4::text::jsonb)', [
    site,
    id,
    version,
    JSON.stringify(content),
  ])
  for (const [i, s] of content.sources.entries()) {
    await q(
      `insert into rdif.citations(site_id,rdi_id,version,ordinal,revision_id,page)
      values ($1,$2,$3,$4,$5,$6)`,
      [site, id, version, i, s.docId, s.page],
    )
  }
}

/** Solo se agrega el delta. Las firmas y las instantáneas de versiones nunca se sobreescriben. */
export async function persist(
  q: Query,
  site: string,
  r: Rdi,
  previous?: Rdi,
  ack?: Acknowledgement,
  pdfId?: string,
) {
  const keys = [
    site,
    r.id,
    r.state,
    r.version,
    r.updatedAt,
    r.folio ?? null,
    r.issuedAt ?? null,
    pdfId ?? null,
  ]
  if (!previous)
    await q(
      `insert into rdif.rdis(site_id,id,state,version,updated_at,folio,issued_at,pdf_id,issue_id)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [...keys, r.issueId],
    )
  else
    await q(
      `update rdif.rdis set state=$3,version=$4,updated_at=$5,folio=$6,issued_at=$7,pdf_id=$8
    where site_id=$1 and id=$2`,
      keys,
    )
  if (!previous || r.version !== previous.version) await insertVersion(q, site, r.id, r.version, r.content)
  for (const [i, e] of r.events.entries()) {
    if (previous && i < previous.events.length) continue
    await q(
      `insert into rdif.events(site_id,rdi_id,ordinal,version,member_id,snapshot,acknowledged)
      values ($1,$2,$3,$4,$5,$6::text::jsonb,$7::text::jsonb)`,
      [site, r.id, i, e.version, e.by.id, JSON.stringify(e), ack ? JSON.stringify(ack) : null],
    )
  }
  if (r.state === 'issued' || r.state === 'closed') {
    await q('update rdif.issues set closed=true,research_id=null where site_id=$1 and id=$2', [
      site,
      r.issueId,
    ])
  }
}
