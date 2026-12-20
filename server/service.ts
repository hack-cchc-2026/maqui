import { documentSources } from '../lib/precedence'
import { seriesState } from '../lib/document-edit'
import { canFollow, followEvent } from '../lib/rdi-form'
import { rememberAnswer } from './context'
import { MAX_DOCUMENT_PAGES } from '../lib/document-limits'
import { canReviewInOffice, canUploadDocuments } from '../lib/types'
import { proposal } from '../lib/proposal'
import { displayRevision } from '../lib/revision'
import { requestMetadata } from './request-metadata'
import { isDeepStrictEqual } from 'node:util'
import type { Issue, Workspace, Rdi, Crop } from '../lib/types'
import { allowed, ensure, Problem, type Command } from './input'
import {
  demo,
  accounts,
  signatureMailer,
  sendsIssuedPdf,
  addDocument,
  hash,
  readFileBytes,
  scoped,
  storeFile,
  type Scope,
  type Session,
} from './db'
import { queueIssuedPdf, queueTaskNotice } from './signature-notices'
import { workspace, persist, insertTopic, documents } from './repository'
import { advance, alerts, draft, responsible, event, withCrop } from './workflow'
import { analyze, split } from './analysis'
import { forgetReview, reviewBinding, saveReview, takeReview, type ReviewPacket } from './verification-retry'
import { conflicts, place, kind, openingCode, draftConflict } from './topics'
import { activeTemplate, changeTemplate, renderForSite } from './templates'
import { inspectPdf } from './pdf'
import { loadIndexes, prepareIndex, storeIndex } from './index-store'

type Extras = { focus?: string; ids?: string[]; createdFromProposal?: true }
export type ResponseData = Workspace & Extras
const oneCase = 'Delimita una sola problemática por RDI antes de continuar.'
function openIssue(w: Workspace, id: string) {
  const issue = w.issues.find((i) => i.id === id)
  ensure(issue, 'Esta problemática no está disponible.', 404)
  ensure(!issue.closed, 'La investigación ya se cerró.')
  const r = w.rdis.find((r) => r.issueId === id)
  allowed(r ? responsible(r, w.user) : issue.authorId === w.user.id)
  return issue
}
function record(w: Workspace, id: string) {
  const r = w.rdis.find((r) => r.id === id)
  ensure(r, 'La RDI no está disponible en esta obra.', 404)
  return r
}

async function separate(ctx: Scope, text: string, requestId: string) {
  const { q, site, user } = ctx
  const existing = await q<{ id: string; input_hash: string }>(
    `select id,input_hash from rdif.issues
    where site_id=$1 and author_id=$2 and request_id=$3 order by ordinal`,
    [site.id, user.id, requestId],
  )
  if (existing.length) {
    ensure(existing[0].input_hash === hash(text), 'Esta solicitud corresponde a otra observación.')
    return existing.map((i) => i.id)
  }
  const topics = split(text)
  ensure(
    topics.length && topics.length <= 20,
    'Ingresa entre una y veinte observaciones por investigación.',
    422,
  )
  const template = await activeTemplate(ctx)
  const ids: string[] = []
  for (const [i, topic] of topics.entries()) {
    ids.push(
      (
        await insertTopic(q, site.id, user.id, requestId, i, text, {
          ...topic,
          ...(template ? { template } : {}),
        })
      ).id,
    )
  }
  return ids
}

/** La inferencia no retiene una conexión SQL ni bloquea al autor mientras edita. */
// Each investigation has already rechecked membership and the current catalog.
// Share only concurrent reads for that exact local principal and revision.
// Never retain file promises after completion or reuse remote storage sessions.
const reading = new Map<string, Promise<Uint8Array>>()
async function researchFile(session: Session, id: string) {
  const load = () => scoped(session, false, (ctx) => readFileBytes(ctx, id))
  if (session.storage || !session.siteId) return load()
  const key = JSON.stringify([session.siteId, session.userId, id])
  const pending = reading.get(key)
  if (pending) return pending
  const job = load().finally(() => reading.delete(key))
  reading.set(key, job)
  return job
}

async function research(
  session: Session,
  id: string,
  crop?: Crop,
  report?: (line: string) => void,
  attemptId: string = crypto.randomUUID(),
  retryVerification?: string,
) {
  const token = crypto.randomUUID()
  const { input, binding, retry } = await scoped(session, true, async (ctx) => {
    const w = await workspace(ctx)
    const issue = openIssue(w, id)
    const docs = w.docs.filter((d) => d.current)
    const binding = reviewBinding(w.site.id, w.user, issue, docs)
    if (retryVerification) {
      ensure(
        !crop && attemptId !== retryVerification,
        'La verificación requiere el recorte original y un intento nuevo.',
        422,
      )
      ensure(
        process.env.RDIF_AI === 'openai' &&
          issue.finding?.outcome === 'review' &&
          issue.finding.attemptId === retryVerification,
        'La investigación cambió. Actualiza la ficha antes de continuar.',
      )
    }
    if (crop)
      ensure(
        docs.some((d) => d.id === crop.docId && d.pages >= crop.page),
        'El recorte no pertenece a una lámina vigente.',
        422,
      )
    await ctx.q('update rdif.issues set research_id=$3 where site_id=$1 and id=$2', [w.site.id, id, token])
    const retry = retryVerification ? takeReview(binding, retryVerification) : undefined
    ensure(
      !retryVerification || retry,
      'La verificación guardada venció, ya está en uso o cambiaron los antecedentes. Vuelve a investigar.',
    )
    if (!retryVerification) forgetReview(w.site.id, id)
    return {
      binding,
      retry,
      input: {
        issue,
        docs,
        issued: w.rdis.filter((r) => r.state === 'issued'),
        crop,
      },
    }
  })
  report?.('Obra y permisos verificados · ' + input.docs.length + ' revisiones vigentes')
  let suspended: ReviewPacket | undefined
  const finding = await analyze(
    {
      report,
      ...input,
      loadIndex:
        demo() || accounts()
          ? async (ids) => {
              allowed(ids.every((id) => input.docs.some((d) => d.id === id)))
              return scoped(session, false, ({ q, site }) => loadIndexes(q, site.id, ids))
            }
          : undefined,
      read: async (docId) => {
        allowed(input.docs.some((d) => d.id === docId))
        return researchFile(session, docId)
      },
    },
    {
      retry: retry?.packet,
      suspend: (packet) => {
        suspended = packet
      },
    },
  )
  await scoped(session, true, async (ctx) => {
    const w = await workspace(ctx)
    const current = openIssue(w, id)
    if (retry || suspended)
      ensure(
        isDeepStrictEqual(binding, reviewBinding(w.site.id, w.user, current, w.docs)),
        'Cambió la observación o la documentación durante la verificación. Vuelve a investigar.',
      )
    for (const s of finding.sources) {
      ensure(
        input.docs.some(
          (d) =>
            d.id === s.docId &&
            d.code === s.code &&
            d.rev === s.rev &&
            s.page >= 1 &&
            Number.isInteger(s.page) &&
            d.pages >= s.page,
        ),
        'Referencia no comprobable. Reintenta la investigación.',
        422,
      )
      ensure(
        w.docs.some(
          (d) =>
            d.id === s.docId &&
            d.current &&
            isDeepStrictEqual(
              d,
              input.docs.find((old) => old.id === d.id),
            ),
        ),
        'Cambió un plano durante la investigación. Vuelve a investigar.',
      )
    }
    if (finding.match)
      ensure(
        input.issued.some((r) => r.id === finding.match!.id && r.folio === finding.match!.folio),
        'Coincidencia no comprobable.',
        422,
      )
    const saved = await ctx.q(
      `update rdif.issues set finding=$4::text::jsonb,research_id=null
      where site_id=$1 and id=$2 and research_id=$3 and not closed returning id`,
      [w.site.id, id, token, JSON.stringify({ ...finding, attemptId })],
    )
    ensure(saved.length, 'La observación cambió. Se ignoró el resultado anterior.')
  })
  if (suspended && finding.outcome === 'review') saveReview(binding, attemptId, suspended, retry?.until)
}

function checkEdit(content: Rdi['content'], issue: Issue, previous: Rdi) {
  const conflict = draftConflict(content)
  if (conflict) throw new Problem(oneCase + ' Revisa ' + conflict + '.', 422)
  const identified = [content.text, content.question]
  const types = new Set(identified.map(kind).filter(Boolean))
  const codes = new Set(identified.map(openingCode).filter(Boolean))
  if (content.sources.length) {
    const subject = kind(issue.text)
    const code = openingCode(issue.text)
    ensure(
      (!subject || !types.size || types.has(subject)) && (!code || !codes.size || codes.has(code)),
      'Los respaldos corresponden a otro elemento. Vuelve a investigar.',
      422,
    )
    const original = place(issue.location + ' ' + issue.text)
    ensure(
      !conflicts(original, place(content.location)) &&
        !conflicts(original, place(content.text)) &&
        !conflicts(original, place(content.question)),
      'La ubicación cambió. Actualiza el contexto y vuelve a investigar antes de usar estos respaldos.',
      422,
    )
    if (conflicts(place(previous.content.location), original)) {
      ensure(
        content.sources.every((s) => issue.finding?.sources.some((f) => isDeepStrictEqual(s, f))),
        'Revisa los respaldos de la nueva ubicación.',
        422,
      )
    }
  }
}

type Transition = ReturnType<typeof advance>
function requireOffice(w: Workspace, r: Rdi) {
  ensure(
    canReviewInOffice(w.members, r.author),
    'Asigna un integrante activo de Oficina Técnica en Equipo antes de derivar la RDI.',
  )
}

async function transition(ctx: Scope, w: Workspace, input: Extract<Command, { version: number }>) {
  const r = record(w, input.id)
  const issue = w.issues.find((i) => i.id === r.issueId)!
  const { q, site, user } = ctx
  if (input.action === 'save') checkEdit(input.content, issue, r)
  if (
    input.action === 'forward' ||
    (input.action === 'return' && r.author.role === 'admin' && user.role === 'admin')
  )
    requireOffice(w, r)
  let folio: string | undefined
  if (input.action === 'issue') {
    const [number] = await q<{ next_folio: number }>('select next_folio from rdif.sites where id=$1', [
      site.id,
    ])
    folio = 'RDI-' + String(number.next_folio).padStart(3, '0')
  }
  const change: Transition = advance(r, user, input, issue, folio)
  if (!change) return
  if (input.action === 'sign' || input.action === 'issue') checkEdit(r.content, issue, r)
  const { next, ack } = change
  let pdfId: string | undefined
  if (next.state === 'issued') {
    try {
      const bytes = await renderForSite(ctx, next, issue.template)
      ensure(
        bytes.length > 100 && Buffer.from(bytes.subarray(0, 5)).toString() === '%PDF-',
        'El PDF generado no es válido.',
        503,
      )
      pdfId = crypto.randomUUID()
      await storeFile(ctx, pdfId, bytes, 'emissions')
      await readFileBytes(ctx, pdfId)
      await q('update rdif.sites set next_folio=next_folio+1 where id=$1', [site.id])
    } catch (e) {
      if (e instanceof Problem) throw e
      throw new Problem('No se pudo generar el PDF. La RDI sigue aprobada. Reintenta.', 503)
    }
  }
  if (input.action === 'sign' || input.action === 'issue') {
    // Lectura fresca, bajo el mismo bloqueo que publica nuevas revisiones.
    const latest = await documents(ctx)
    const cited = { ...r.content, sources: documentSources(r) }
    const original = alerts(cited, w.docs)
    ensure(
      isDeepStrictEqual(alerts(cited, latest), original),
      'Cambió una fuente. Vuelve a comparar las revisiones.',
    )
  }
  await persist(q, site.id, next, r, ack, pdfId)
  if (ctx.account && signatureMailer()) await queueTaskNotice(ctx, next)
  if (input.action === 'issue' && ctx.account && sendsIssuedPdf()) await queueIssuedPdf(ctx, next)
}

// Resolve optional form defaults before taking the write lock. Use only
// the stored finding and authorized files, also for older investigations.
async function draftDefaults(session: Session, id: string) {
  const snapshot = await scoped(session, false, async (ctx) => {
    const w = await workspace(ctx)
    if (w.rdis.some((r) => r.issueId === id)) return
    const issue = openIssue(w, id)
    return { docs: w.docs, finding: issue.finding }
  })
  if (!snapshot) return
  const sources = snapshot.finding?.verified ? snapshot.finding.sources : []
  const fields = await requestMetadata(snapshot.docs, sources, (docId) => researchFile(session, docId))
  return { ...snapshot, fields }
}

export async function execute(
  session: Session,
  input: Command,
  report?: (line: string) => void,
): Promise<ResponseData> {
  ensure(
    'userId' in input && session.userId === input.userId && session.siteId === input.siteId,
    'Cambió tu sesión o la obra. Actualiza la página antes de continuar.',
    409,
  )
  if (input.action === 'analyze') {
    await research(session, input.id, input.crop, report, input.attemptId, input.retryVerification)
    return scoped(session, false, workspace)
  }
  const defaults = input.action === 'create' ? await draftDefaults(session, input.id) : undefined
  const result = await scoped(session, true, async (ctx) => {
    const { q, site, user } = ctx
    const extra: Extras = {}
    switch (input.action) {
      case 'deleteClosed':
        await deleteClosed(ctx, input)
        break
      case 'cropFinding': {
        const w = await workspace(ctx)
        const issue = openIssue(w, input.id)
        const f = issue.finding
        ensure(
          !w.rdis.some((r) => r.issueId === issue.id),
          'Esta investigación ya tiene borrador. Abre la ficha para recortar.',
        )
        ensure(
          f &&
            (f.attemptId ?? null) === input.attemptId &&
            isDeepStrictEqual(f.sources[input.index]?.manualRect ?? null, input.previous),
          'La evidencia cambió. Actualiza la investigación antes de recortar.',
        )
        const sources = withCrop(f.sources, input)
        await q(
          `update rdif.issues set finding=$3::text::jsonb,research_id=null where site_id=$1 and id=$2`,
          [site.id, issue.id, JSON.stringify({ ...f, sources })],
        )
        break
      }
      case 'follow': {
        allowed(canFollow(user.role))
        const r = record(await workspace(ctx), input.id)
        ensure(r.state === 'issued', 'Registra la respuesta después de emitir la solicitud.')
        const previous = followEvent(r)
        if (isDeepStrictEqual(previous?.follow, input.follow)) break
        ensure(
          input.events === r.events.length,
          'Otra persona actualizó el seguimiento. Revisa el historial antes de guardar.',
        )
        const log = { ...event(user, r.version, 'Seguimiento B y C'), follow: input.follow }
        // Only append to the existing audit trail. Do not update the issued row or its file.
        await q(
          'insert into rdif.events(site_id,rdi_id,ordinal,version,member_id,snapshot) values ($1,$2,$3,$4,$5,$6::text::jsonb)',
          [site.id, r.id, r.events.length, r.version, user.id, JSON.stringify(log)],
        )
        break
      }
      case 'template':
      case 'standard':
        await changeTemplate(ctx, input)
        break
      case 'split':
        extra.ids = await separate(ctx, input.text, input.requestId)
        break
      case 'editDocument':
      case 'deleteDocument':
        await manageDocument(ctx, input)
        break
      case 'upload': {
        allowed(canUploadDocuments(user))
        const { code, rev, title, type, discipline, file } = input
        const { bytes, pages, index } = await checkedPdf(file)
        const revisionId = crypto.randomUUID()
        await addDocument(
          ctx,
          { id: revisionId, code, rev, title, type, discipline, pages, current: true },
          bytes,
        )
        if (index && (demo() || accounts())) await storeIndex(q, site.id, revisionId, hash(bytes), index)
        break
      }
      case 'create':
      case 'context':
      case 'dismiss': {
        const w = await workspace(ctx)
        const current = w.rdis.find((r) => r.issueId === input.id)
        if (input.action === 'create' && input.forward) allowed(user.role === 'admin')
        // A repeated creation after the handoff can reopen the same record, never reroute it.
        if (input.action === 'create' && current && current.author.id === user.id) {
          ensure(!['issued', 'closed'].includes(current.state), 'La investigación ya se cerró.')
          if (input.forward)
            ensure(current.state === 'office', 'La RDI ya existe. Abre la ficha para revisar su estado.')
          extra.focus = current.id
          break
        }
        const issue = openIssue(w, input.id)
        if (input.action === 'create') {
          if (current) extra.focus = current.id
          else {
            ensure(split(issue.text).length === 1, oneCase, 422)
            let r = draft(issue, user)
            if (
              defaults &&
              isDeepStrictEqual(defaults.docs, w.docs) &&
              isDeepStrictEqual(defaults.finding, issue.finding)
            ) {
              const { disciplines, projectId } = defaults.fields
              if (disciplines) r.content.disciplines = disciplines
              if (projectId) r.content.form = { projectId }
            }
            if (input.attemptId) {
              const f = issue.finding
              ensure(
                f?.attemptId === input.attemptId && f.outcome === 'new' && f.verified,
                'El resultado de Luna cambió. Actualiza la investigación antes de crear la RDI.',
              )
              // Populate from the stored finding, never from client-supplied citations.
              const content = proposal(issue, r.content, f)
              checkEdit(content, issue, r)
              r.content = content
              r.versions = [content]
              extra.createdFromProposal = true
            }
            if (input.forward) {
              requireOffice(w, r)
              r = advance(
                r,
                user,
                {
                  action: 'forward',
                  id: r.id,
                  userId: user.id,
                  siteId: site.id,
                  version: r.version,
                  state: r.state,
                },
                issue,
              )!.next
            }
            await persist(q, site.id, r)
            if (input.forward && ctx.account && signatureMailer()) await queueTaskNotice(ctx, r)
            extra.focus = r.id
          }
        } else if (input.action === 'dismiss') {
          ensure(!current, 'Confirma el cierre desde el borrador.')
          await q('update rdif.issues set closed=true,research_id=null where site_id=$1 and id=$2', [
            site.id,
            input.id,
          ])
        } else {
          ensure('text' in input, 'Acción no válida.', 400)
          const topics = split(input.text)
          ensure(topics.length === 1, oneCase, 422)
          await q(
            `update rdif.issues set topic=$3::text::jsonb,finding=null,research_id=null
            where site_id=$1 and id=$2`,
            [
              site.id,
              input.id,
              JSON.stringify({
                ...topics[0],
                template: issue.template,
                context: input.text,
                clarification: rememberAnswer(issue, input.text),
              }),
            ],
          )
        }
        break
      }
      default:
        ensure('version' in input, 'Acción no válida.', 400)
        await transition(ctx, await workspace(ctx), input)
    }
    return { ...(await workspace(ctx)), ...extra }
  })
  if (input.action === 'deleteClosed' || input.action === 'context' || input.action === 'dismiss')
    forgetReview(result.site.id, input.id)
  if (
    ['sign', 'issue', 'forward', 'return'].includes(input.action) ||
    (input.action === 'create' && input.forward)
  )
    signatureMailer()?.wake()
  return result
}

export async function download(session: Session, kind: 'doc' | 'rdi' | 'preview' | 'follow', id: string) {
  return scoped(session, false, async (ctx) => {
    const { q, site } = ctx
    if (kind === 'doc') {
      const [d] = await q<{ code: string; rev: string }>(
        'select code,rev from rdif.revisions where site_id=$1 and id=$2',
        [site.id, id],
      )
      ensure(d, 'No se encontró esta revisión.', 404)
      return { name: d.code + '-' + displayRevision(d.rev), bytes: await readFileBytes(ctx, id) }
    }
    const w = await workspace(ctx)
    const r = record(w, id)
    if (kind === 'follow') {
      ensure(r.state === 'issued' && followEvent(r), 'Aún no hay seguimiento registrado.', 404)
      return {
        name: r.folio + '-seguimiento',
        bytes: await renderForSite(ctx, r, w.issues.find((i) => i.id === r.issueId)?.template),
      }
    }
    if (kind === 'preview' && r.state !== 'issued')
      return {
        name: 'Vista-previa',
        bytes: await renderForSite(ctx, r, w.issues.find((i) => i.id === r.issueId)?.template),
      }
    const [f] = await q<{ pdf_id: string }>(
      "select pdf_id from rdif.rdis where site_id=$1 and id=$2 and state='issued'",
      [site.id, id],
    )
    ensure(f, 'Este documento aún no se emite.', 404)
    return { name: r.folio!, bytes: await readFileBytes(ctx, f.pdf_id) }
  })
}

async function checkedPdf(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  ensure(Buffer.from(bytes.subarray(0, 5)).toString() === '%PDF-', 'El archivo debe ser un PDF.', 422)
  const info = await inspectPdf(bytes, 1).catch(() => {
    throw new Problem(
      `No se pudo leer el PDF. Revisa que no tenga contraseña y tenga hasta ${MAX_DOCUMENT_PAGES} páginas.`,
      422,
    )
  })
  const index = await prepareIndex(bytes, info.pages).catch(() => undefined)
  return { bytes, pages: info.pages, index }
}

// scoped(..., true) holds the site's write lock through the entire operation.
// A closed issue may still have an issued RDI. Never infer eligibility from
// the issue flag alone, nor remove a citation without its complete record.
async function deleteClosed(ctx: Scope, input: Extract<Command, { action: 'deleteClosed' }>) {
  const { q, site, user } = ctx
  allowed(user.role === 'admin' && !ctx.storage)
  const key = [site.id, input.id]
  const [record] = await q<{ id: string | null; state: string | null; version: number | null }>(
    `select r.id,r.state,r.version from rdif.issues i
     left join rdif.rdis r on r.site_id=i.site_id and r.issue_id=i.id
     where i.site_id=$1 and i.id=$2 and i.closed and i.research_id is null
       and r.folio is null and r.pdf_id is null and r.issued_at is null for update of i`,
    key,
  )
  const changed =
    'Solo se pueden eliminar registros cerrados sin emisión. Actualiza la lista y revisa la ficha.'
  ensure(record, changed)
  if (input.draft) {
    const { id, version } = input.draft
    ensure(record.state === 'closed' && record.id === id && record.version === version, changed)
    const draftKey = [site.id, id]
    await q(
      `select set_config('rdif.delete_site',$1,true),set_config('rdif.delete_rdi',$2,true),
      set_config('rdif.delete_actor',$3,true)`,
      [site.id, id, user.id],
    )
    // Signature notices cascade with their event. The current-version FK
    // is deferred until commit. A failed final check rolls everything back.
    await q('delete from rdif.events where site_id=$1 and rdi_id=$2', draftKey)
    await q('delete from rdif.citations where site_id=$1 and rdi_id=$2', draftKey)
    await q('delete from rdif.versions where site_id=$1 and rdi_id=$2', draftKey)
    const removed = await q(
      `delete from rdif.rdis where site_id=$1 and id=$2 and issue_id=$3
      and state='closed' and version=$4 returning id`,
      [...draftKey, input.id, version],
    )
    ensure(removed.length === 1, changed)
  } else ensure(record.id === null, changed)
  const removed = await q(
    'delete from rdif.issues where site_id=$1 and id=$2 and closed and research_id is null returning id',
    key,
  )
  ensure(removed.length === 1, changed)
}

async function manageDocument(
  ctx: Scope,
  input: Extract<Command, { action: 'editDocument' | 'deleteDocument' }>,
) {
  const { q, site, user } = ctx
  allowed(user.role === 'admin')
  ensure(!ctx.storage, 'La gestión de archivos está habilitada en la instalación local.', 403)
  const docs = await documents(ctx)
  const doc = docs.find((d) => d.id === input.id)
  ensure(
    doc && seriesState(docs, doc.code) === input.previous,
    'El documento cambió. Cierra esta ventana y vuelve a abrirlo.',
  )
  const other = docs.filter((d) => d.code === doc.code && d.id !== doc.id)
  const key = [site.id, doc.id]
  const rename = input.action === 'editDocument' && input.code !== doc.code
  if (
    input.action === 'deleteDocument' ||
    input.file ||
    rename ||
    displayRevision(input.rev) !== displayRevision(doc.rev)
  ) {
    const cited = await q(
      `select r.id from rdif.revisions r where r.site_id=$1
      and (r.id=$2 or ($3::boolean and r.code=$4))
      and (exists(select 1 from rdif.citations c where c.site_id=r.site_id and c.revision_id=r.id)
      or exists(select 1 from rdif.issues i where i.site_id=r.site_id and
        i.finding->'sources' @> jsonb_build_array(jsonb_build_object('docId',r.id)))) limit 1`,
      [...key, rename, doc.code],
    )
    ensure(
      !cited.length,
      'Una investigación o RDI cita esta fuente. Revisa los registros vinculados en Editar documento → Eliminar. Las fichas abiertas o emitidas conservan su respaldo.',
    )
  }
  async function remove() {
    await q('delete from rdif.library where site_id=$1 and revision_id=$2', key)
    await q('delete from rdif.revisions where site_id=$1 and id=$2', key)
    await q('delete from rdif.files where site_id=$1 and id=$2', key)
  }
  if (input.action === 'deleteDocument') {
    if (doc.current && other.length)
      ensure(
        other.some((d) => d.id === input.promote),
        'Elige la revisión que quedará vigente.',
        422,
      )
    else ensure(!input.promote, 'La selección de revisión no corresponde.', 422)
    await remove()
    if (input.promote)
      await q('update rdif.revisions set current=true where site_id=$1 and id=$2', [site.id, input.promote])
  } else {
    const { title, type, discipline, code, file } = input
    const rev = displayRevision(input.rev)
    ensure(
      !other.some((d) => displayRevision(d.rev).toUpperCase() === rev),
      'Ya existe esa revisión del documento.',
    )
    if (rename) {
      ensure(!docs.some((d) => d.code.toUpperCase() === code), 'El código ya pertenece a otro documento.')
      await q('insert into rdif.documents(site_id,code) values($1,$2) on conflict do nothing', [
        site.id,
        code,
      ])
      await q('update rdif.revisions set code=$3 where site_id=$1 and code=$2', [site.id, doc.code, code])
    }
    if (file) {
      const { bytes, pages, index } = await checkedPdf(file)
      const revisionId = crypto.randomUUID()
      await remove()
      await addDocument(
        ctx,
        { id: revisionId, code, rev, title, type, discipline, pages, current: doc.current },
        bytes,
      )
      if (index && (demo() || accounts())) await storeIndex(q, site.id, revisionId, hash(bytes), index)
    } else {
      await q('update rdif.revisions set rev=$3,title=$4,type=$5,discipline=$6 where site_id=$1 and id=$2', [
        ...key,
        rev === displayRevision(doc.rev) ? doc.rev : rev,
        title,
        type,
        discipline,
      ])
      if (type === 'Referencia')
        await q(
          `insert into rdif.library(site_id,revision_id,scope) values($1,$2,$3)
        on conflict(site_id,revision_id) do update set scope=excluded.scope`,
          [...key, 'Referencia · ' + discipline],
        )
      else if (doc.type === 'Referencia')
        await q('delete from rdif.library where site_id=$1 and revision_id=$2', key)
    }
  }
  if (rename || (!other.length && input.action === 'deleteDocument'))
    await q('delete from rdif.documents where site_id=$1 and code=$2', [site.id, doc.code])
}
