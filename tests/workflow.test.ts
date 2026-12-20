import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { NextRequest } from 'next/server'
import { GET, POST } from '../app/api/work/route'
import { GET as file } from '../app/api/file/route'
import { closeLocal, scoped, transaction } from '../server/db'
import { workspace } from '../server/repository'
import { download, execute, type ResponseData } from '../server/service'
import { seriesState } from '../lib/document-edit'
import { loadIndexes } from '../server/index-store'
import { command } from '../server/input'
import type { Role, Rdi, Workspace } from '../lib/types'

let dir: string
before(async () => {
  process.env.RDIF_MODE = 'demo'
  process.env.RDIF_AI = 'demo'
  process.env.RDIF_TEST_FIXTURES = '1'
  delete process.env.RAILWAY_ENVIRONMENT
  dir = await mkdtemp(join(tmpdir(), 'rdif-ensayo-'))
  process.env.RDIF_DATA_DIR = dir
})
after(async () => {
  await closeLocal()
  await rm(dir, { recursive: true, force: true })
})

const observation =
  'Baño del departamento 304 en la torre B, piso 3. Los planos de arquitectura y estructuras difieren en el ancho del vano V-01 entre los ejes B y C.'
const request = (userId: Role, action: string, payload: object = {}) => {
  const s = { userId, siteId: 'robles' }
  return execute(s, command.parse({ ...s, action, ...payload }))
}
const field = { userId: 'field', siteId: 'robles' }
const work = () => scoped(field, false, workspace)
const lookup = (w: Workspace, id: string) => w.rdis.find((r) => r.id === id)!
const ref = (r: Rdi) => ({ id: r.id, state: r.state, version: r.version })
const step = async (user: Role, r: Rdi, action = 'sign', body: object = {}) =>
  lookup(
    await request(user, action, {
      ...ref(r),
      ...(action === 'issue' ? { emission: { priority: 'Alta', required: '2027-02-20' } } : {}),
      ...body,
    }),
    r.id,
  )
const single = async (user: Role = 'field', text = observation) => {
  const w = await request(user, 'split', { text, requestId: crypto.randomUUID() })
  assert.equal(w.ids?.length, 1)
  const d = await request(user, 'create', { id: w.ids![0] })
  return lookup(d, d.focus!)
}
async function proposal(r: Rdi) {
  const user = r.author.role
  const w = await request(user, 'analyze', { id: r.issueId })
  const f = w.issues.find((i) => i.id === r.issueId)!.finding!
  const content = {
    ...r.content,
    question: f.question,
    background: f.summary,
    pending: f.pending,
    sources: f.sources.filter((s) => s.kind === 'used'),
  }
  return step(user, r, 'save', { content })
}
const withDoc = async () => proposal(await single())

test('API real valida sesión, origen, rol, obra, forma singular e idempotencia de la observación', async () => {
  const host = '127.0.0.1:3000'
  const url = 'http://' + host + '/api/'
  const noSession = await file(new NextRequest(url + 'file?doc=a-103-04', { headers: { host } }))
  assert.equal(noSession.status, 401)
  const read = await GET(new NextRequest(url + 'work', { headers: { host } }))
  assert.equal(read.status, 200)
  const w = (await read.json()) as Workspace
  assert.equal(w.examples, true)
  assert.equal(w.user.role, 'field')
  assert.equal(w.sites.length, 1)
  assert.equal(w.rdis.filter((r) => r.state === 'issued').length, 1)
  const cookie = read.headers.get('set-cookie')!.split(';')[0]
  function send(payload: object, origin = 'http://' + host) {
    return POST(
      new NextRequest(url + 'work', {
        method: 'POST',
        headers: { cookie, host, origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...field, ...payload }),
      }),
    )
  }
  const split = { action: 'split', text: observation, requestId: crypto.randomUUID() }
  assert.equal((await send(split, 'https://invalido.test')).status, 403)
  assert.equal((await send({ ...split, userId: 'admin' })).status, 409)
  assert.equal((await send({ ...split, siteId: 'sur' })).status, 409)
  assert.equal((await send({ action: 'site', id: 'sur' })).status, 403)
  assert.equal((await send({ action: 'create', id: ['a', 'b'] })).status, 422)
  assert.equal((await send({ action: 'create', id: 'a', ids: ['a', 'b'] })).status, 422)
  const [first, second] = await Promise.all([send(split), send(split)])
  assert.equal(first.status, 200)
  const a = (await first.json()) as ResponseData,
    b = (await second.json()) as ResponseData
  assert.deepEqual(a.ids, b.ids)
  // Fixture with an already checked result. The human crop must never re-run analysis.
  const id = a.ids![0],
    attemptId = crypto.randomUUID()
  const result = await request('field', 'analyze', { id, attemptId })
  const finding = result.issues.find((i) => i.id === id)!.finding!
  const index = finding.sources.findIndex((s) => s.kind === 'used')
  const source = finding.sources[index]
  await scoped(field, true, ({ q }) =>
    q(
      "update rdif.issues set finding=jsonb_set(finding,'{verified}','true'::jsonb) where site_id=$1 and id=$2",
      [field.siteId, id],
    ),
  )
  const selection = { docId: source.docId, page: source.page, index, rect: [0.15, 0.21, 0.5, 0.32] }
  const crop = { action: 'cropFinding', id, attemptId, previous: null, ...selection }
  assert.equal((await send({ ...crop, page: source.page + 1 })).status, 422)
  assert.equal((await send({ ...crop, rect: [0, 0, 0.001, 1] })).status, 422)
  assert.equal((await send({ ...crop, attemptId: crypto.randomUUID() })).status, 409)
  assert.equal(
    (await send({ ...crop, index: finding.sources.findIndex((s) => s.kind === 'discarded') })).status,
    422,
  )
  assert.equal((await send(crop)).status, 200)
  assert.equal((await send(crop)).status, 409)
  const create = { action: 'create', id, attemptId }
  const [r1, r2] = await Promise.all([send(create), send(create)])
  const created = (await r1.json()) as ResponseData
  assert.equal(created.focus, (await r2.json()).focus)
  const saved = lookup(created, created.focus!)
  assert.deepEqual(saved.content.sources[0], { ...source, manualRect: selection.rect })
  assert.equal((await send({ ...crop, previous: selection.rect })).status, 409)
  const frame = { ...selection, index: 0, rect: [0.1, 0.2, 0.71, 0.45] }
  await assert.rejects(step('office', saved, 'cropDraft', frame), /permiso/)
  await assert.rejects(step('field', saved, 'cropDraft', { ...frame, docId: 'other' }), /página/)
  const edited = await step('field', saved, 'cropDraft', frame)
  assert.equal(edited.version, saved.version + 1)
  assert.deepEqual(edited.versions[0], saved.content)
  assert.deepEqual(edited.content.sources[0], { ...source, manualRect: frame.rect })
  const repeated = await step('field', edited, 'cropDraft', frame)
  assert.equal(repeated.version, edited.version)
  await assert.rejects(step('field', saved, 'cropDraft', frame), /versión/)
  const signed = await step('field', edited)
  await assert.rejects(step('field', signed, 'cropDraft', frame), /permiso/)
  const office = await step('office', signed, 'cropDraft', { ...frame, rect: [0, 0, 0.5, 0.5] })
  assert.deepEqual(office.signatures, signed.signatures)
  assert.equal(office.state, 'office')
  await step('office', office, 'close', { reason: 'Fin de prueba de recorte' })

  const original = await file(new NextRequest(url + 'file?doc=a-103-04', { headers: { host, cookie } }))
  assert.equal(original.status, 200)
  assert.equal(original.headers.get('content-type'), 'application/pdf')
  await assert.rejects(() => scoped({ userId: 'field', siteId: 'sur' }, false, workspace), /permiso/)
  await assert.rejects(() => download({ userId: 'admin', siteId: 'sur' }, 'doc', 'a-103-04'), /revisión/)
})

test('Tres casos independientes, se cierran dos sin emitir, se protege el caso activo y su respaldo', async () => {
  const w = await request('field', 'split', {
    requestId: crypto.randomUUID(),
    text: 'Piso 3, torre B, depto. 304. Falta definir el piso del baño. El ducto de ventilación topa con la viga V-12. El ancho del vano V-01 cambia entre arquitectura y estructuras.',
  })
  assert.equal(w.ids?.length, 3)
  const [p, d, v] = w.ids!
  for (const [i, id] of [p, d, v].entries()) {
    const result = await request('field', 'analyze', { id })
    const finding = result.issues.find((t) => t.id === id)?.finding
    assert.equal(finding?.outcome, ['clear', 'similar', 'new'][i])
    if (i === 1) assert.equal(finding?.match?.folio, 'RDI-014')
    if (i < 2) await request('field', 'dismiss', { id })
  }
  await assert.rejects(() => request('field', 'create', { id: d }), /cerró/)
  const fresh = await request('field', 'context', {
    id: v,
    text: 'En el departamento 502, revisar el ancho del vano V-01.',
  })
  assert.equal(fresh.issues.find((i) => i.id === v)?.finding, undefined)
  assert.equal(fresh.issues.find((i) => i.id === p)?.closed, true)
  assert.equal(fresh.closedRecords, undefined)
  const adminView = await scoped({ userId: 'admin', siteId: 'robles' }, false, workspace)
  const standalone = adminView.closedRecords?.find((t) => t.issueId === p)
  assert.ok(standalone && !standalone.rdiId && standalone.revisions.length)
  assert.equal(standalone.subject, 'Investigación sin borrador')
  assert.ok(!adminView.issues.some((i) => i.id === p))
  await assert.rejects(() => request('admin', 'deleteClosed', { id: v, draft: null }), /cerrados sin emisión/)
  await assert.rejects(() => request('field', 'deleteClosed', { id: p, draft: null }), /permiso/)
  const cleaned = await request('admin', 'deleteClosed', { id: p, draft: null })
  assert.ok(!cleaned.closedRecords?.some((t) => t.issueId === p))
  assert.ok((await work()).issues.some((issue) => issue.id === d))
  await request('field', 'dismiss', { id: v })
  const withSources = await withDoc()
  const r = await single('field', 'Necesito revisar la puerta en departamento 502')
  await assert.rejects(
    () => step('field', r, 'save', { content: { ...r.content, sources: withSources.content.sources } }),
    /respaldo/,
  )
  await assert.rejects(
    () =>
      step('field', r, 'save', { content: { ...r.content, text: 'Ancho de vano y ducto de ventilación' } }),
    /problemática/,
  )
  await assert.rejects(
    () => step('field', r, 'save', { content: { ...r.content, question: '¿Qué ancho tiene el vano V-01?' } }),
    /problemática/,
  )
  await step('field', r, 'close', { reason: 'Se recibió la aclaración interna.' })
  assert.equal((await work()).rdis.filter((x) => x.folio).length, 1)
})

test('Oficina devuelve al autor y política C conserva las firmas de las versiones anteriores', async () => {
  const r = await withDoc()
  assert.equal(r.content.sources.length, 2)
  assert.ok(r.content.background.includes('200 mm'))
  await assert.rejects(() => step('admin', r), /permiso/)
  await assert.rejects(() => step('field', { ...r, version: 1 }), /versión/)
  let active = await step('field', r)
  const again = await step('field', r)
  assert.equal(again.signatures.length, 1)
  assert.equal(active.state, 'office')
  const edit = { content: { ...active.content, subject: 'Revisión de vano V-01' } }
  await assert.rejects(step('field', active, 'save', edit), /permiso/)
  await assert.rejects(step('admin', active, 'save', edit), /permiso/)
  await assert.rejects(
    step('office', active, 'save', {
      content: {
        ...active.content,
        sources: active.content.sources.map((s) => ({ ...s, page: s.page + 1 })),
      },
    }),
    /respaldo/,
  )
  active = await step('office', active, 'return', { reason: 'Corregir el asunto' })
  assert.equal(active.state, 'returned')
  assert.equal(active.signatures.length, 0)
  await assert.rejects(() => step('field', active), /corrección/)
  active = await step('field', active, 'save', {
    content: { ...active.content, subject: 'Confirmación del ancho en V-01' },
  })
  active = await step('field', active)
  active = await step('office', active)
  active = await step('admin', active, 'save', {
    content: { ...active.content, subject: 'V-01 del baño, torre B' },
  })
  active = await step('admin', active)
  assert.deepEqual(
    active.signatures.map((s) => s.version),
    [3, 3, 4],
  )
  assert.equal(active.state, 'approved')
  for (const action of ['return', 'close']) {
    await assert.rejects(step('admin', active, action, { reason: 'Solicitud posterior a la firma final' }), {
      status: 403,
    })
  }
  assert.deepEqual(lookup(await work(), active.id), active)
  active = await step('admin', active, 'save', {
    content: { ...active.content, subject: 'V-01 del baño, torre B, depto. 304' },
  })
  assert.equal(active.state, 'admin')
  assert.deepEqual(
    active.signatures.map((s) => s.version),
    [3, 3],
  )
  await assert.rejects(() => step('admin', active, 'issue'), /permiso/)
  active = await step('admin', active)
  assert.deepEqual(
    active.signatures.map((s) => s.version),
    [3, 3, 5],
  )
  assert.equal(active.events.filter((e) => e.action === 'Firma').length, 5)
  assert.equal(active.versions.length, 5)
})

test('Oficina de origen firma dos veces tras devolución, el administrador mantiene su responsabilidad final', async () => {
  let r = await proposal(await single('office'))
  r = await step('office', r)
  assert.equal(r.state, 'admin')
  r = await step('admin', r, 'return', { reason: 'Precisar elemento' })
  r = await step('office', r, 'save', { content: { ...r.content, subject: 'Definición del vano V-01' } })
  r = await step('office', r)
  r = await step('admin', r)
  assert.deepEqual(
    r.signatures.map((s) => s.by.role),
    ['office', 'admin'],
  )
})

test('Vigencia antes de cada firma y emisión, fallo transaccional, doble exportación, memoria e histórico', async () => {
  const drafts = await Promise.all([withDoc(), withDoc(), withDoc(), withDoc()])
  const a = drafts[0],
    b = await step('field', drafts[1])
  const c = await step('office', await step('field', drafts[2]))
  const d = await step('admin', await step('office', await step('field', drafts[3])))
  // A new verified reading can include precedence after a draft has been prepared.
  const spec = (await work()).docs.find((doc) => doc.current && doc.code === 'EETT')!
  const clause = {
    docId: spec.id,
    code: spec.code,
    rev: spec.rev,
    page: 1,
    kind: 'used',
    precedence: true,
    note: 'Los planos prevalecen sobre las especificaciones.',
  }
  await transaction(field, (q) =>
    q(
      `update rdif.issues set finding = finding || jsonb_build_object('verified',true,'sources',finding->'sources' || $3::text::jsonb) where site_id=$1 and id=$2`,
      [field.siteId, d.issueId, JSON.stringify([clause])],
    ),
  )
  assert.deepEqual(lookup(await work(), d.id).additionalPrecedence, [clause])
  const bytes = (await download(field, 'doc', 'a-103-04')).bytes
  const upload = async (code: string, rev: string, data: Uint8Array = bytes) =>
    request('office', 'upload', {
      code,
      rev,
      title: 'Vano',
      discipline: 'Arquitectura',
      type: 'Plano',
      file: new File([new Uint8Array(data)], 'prueba.pdf', { type: 'application/pdf' }),
    })
  // Derived text follows the revision in the same transaction. Changing a
  // label preserves it, replacing or deleting the PDF removes the old row.
  const indexOf = (id: string, site = 'robles') => transaction(field, (q) => loadIndexes(q, site, [id]))
  const uploaded = await upload('TEST-IND', '01')
  const original = uploaded.docs.find((doc) => doc.code === 'TEST-IND')!
  assert.equal((await indexOf(original.id)).get(original.id)?.length, original.pages)
  assert.equal((await indexOf(original.id, 'other')).size, 0)
  const edit = {
    id: original.id,
    code: original.code,
    rev: original.rev,
    title: 'Nueva descripción',
    type: original.type,
    discipline: original.discipline,
  }
  const renamed = await request('admin', 'editDocument', {
    ...edit,
    previous: seriesState(uploaded.docs, original.code),
  })
  assert.equal((await indexOf(original.id)).size, 1)
  const replaced = await request('admin', 'editDocument', {
    ...edit,
    previous: seriesState(renamed.docs, original.code),
    file: new File([new Uint8Array(bytes)], 'otra.pdf', { type: 'application/pdf' }),
  })
  const replacement = replaced.docs.find((doc) => doc.code === original.code)!
  assert.notEqual(original.id, replacement.id)
  assert.equal((await indexOf(original.id)).size, 0)
  assert.equal((await indexOf(replacement.id)).size, 1)
  await request('admin', 'deleteDocument', {
    id: replacement.id,
    previous: seriesState(replaced.docs, original.code),
  })
  assert.deepEqual(
    await transaction(field, (q) =>
      q('select revision_id from rdif.document_index where revision_id in ($1,$2)', [
        original.id,
        replacement.id,
      ]),
    ),
    [],
  )
  await upload('A-107', '02')
  assert.equal(lookup(await work(), d.id).alerts.length, 0)
  const updated = await upload('A-103', '05', await readFile('fixtures/A-103-05.pdf'))
  for (const [role, r, action] of [
    ['field', a, 'sign'],
    ['office', b, 'sign'],
    ['admin', c, 'sign'],
    ['admin', d, 'issue'],
  ] as const) {
    await assert.rejects(() => step(role, r, action), /fuente/)
    const [{ cited, current }] = lookup(updated, r.id).alerts
    assert.equal(cited.rev, '04')
    assert.equal(current.rev, '05')
  }
  const newAnalysis = await request('office', 'analyze', { id: b.issueId })
  assert.equal(newAnalysis.issues.find((t) => t.id === b.issueId)?.finding?.outcome, 'clear')
  await step('office', b, 'close', { reason: 'Coinciden las dimensiones en la revisión 05.' })
  assert.equal(lookup(await work(), b.id).signatures.length, 1)
  const removeClosed = { id: b.issueId, draft: { id: b.id, version: b.version } }
  for (const role of ['field', 'office'] as const)
    await assert.rejects(() => request(role, 'deleteClosed', removeClosed), /permiso/)
  await assert.rejects(
    () => request('admin', 'deleteClosed', { ...removeClosed, draft: null }),
    /cerrados sin emisión/,
  )
  await assert.rejects(
    () => request('admin', 'deleteClosed', { ...removeClosed, draft: { id: b.id, version: b.version + 1 } }),
    /cerrados sin emisión/,
  )
  const otherSite = { userId: 'admin', siteId: 'sur' }
  await assert.rejects(
    () => execute(otherSite, command.parse({ ...otherSite, action: 'deleteClosed', ...removeClosed })),
    /cerrados sin emisión/,
  )
  await assert.rejects(
    () => transaction(field, (q) => q('delete from rdif.rdis where site_id=$1 and id=$2', ['robles', b.id])),
    /historial está cerrado/,
  )
  const doc05 = updated.docs.find((doc) => doc.code === 'A-103' && doc.current)!
  const removeRevision = {
    id: doc05.id,
    previous: seriesState(updated.docs, doc05.code),
    promote: 'a-103-04',
  }
  await assert.rejects(() => request('admin', 'deleteDocument', removeRevision), /cita esta fuente/)
  const afterRemoval = await request('admin', 'deleteClosed', removeClosed)
  assert.ok(!lookup(afterRemoval, b.id) && !afterRemoval.issues.some((i) => i.id === b.issueId))
  assert.ok(afterRemoval.docs.some((doc) => doc.id === doc05.id && doc.current))
  await assert.rejects(() => request('admin', 'deleteClosed', removeClosed), /cerrados sin emisión/)
  for (const table of ['versions', 'citations', 'events'])
    assert.deepEqual(
      await transaction(field, (q) =>
        q('select 1 from rdif.' + table + ' where site_id=$1 and rdi_id=$2', ['robles', b.id]),
      ),
      [],
    )
  const justify = {
    reason: 'Consulta explícita por la revisión histórica',
    currentIds: [lookup(updated, d.id).alerts[0].current.id],
  }
  for (const emission of [
    undefined,
    {},
    { priority: 'Alta' },
    { required: '2027-02-01' },
    { priority: 'Alta', required: '2027-02-30' },
    { priority: 'Otra', required: '2027-02-01' },
  ]) {
    assert.equal(
      command.safeParse({ userId: 'admin', siteId: 'robles', action: 'issue', ...ref(d), emission }).success,
      false,
    )
  }
  await step('admin', d, 'justify', justify)
  await step('field', a, 'justify', justify)
  assert.equal(lookup(await work(), d.id).alerts.length, 0)
  // El almacenamiento rechaza el archivo durante la emisión. No persiste folio ni queda la RDI en la memoria.
  await transaction(field, (q) =>
    q('alter table rdif.files add constraint simulated_outage check(false) not valid'),
  )
  await assert.rejects(() => step('admin', d, 'issue'), /PDF/)
  assert.equal(lookup(await work(), d.id).state, 'approved')
  await transaction(field, (q) => q('alter table rdif.files drop constraint simulated_outage'))
  // Simula un cambio de revisión dentro de la ventana entre generar el PDF y confirmar la emisión.
  await transaction(field, async (q) => {
    await q(`create function rdif.test_replacement() returns trigger language plpgsql as $$
      begin
        update rdif.revisions set current=false where code='A-103' and current;
        update rdif.revisions set current=true where code='A-103' and rev='03';
        return new;
      end $$`)
    await q(
      'create trigger test_replacement after insert on rdif.files for each row execute function rdif.test_replacement()',
    )
  })
  await assert.rejects(() => step('admin', d, 'issue'), /fuente/)
  assert.equal(lookup(await work(), d.id).state, 'approved')
  await transaction(field, (q) => q('drop trigger test_replacement on rdif.files'))
  const [left, right] = await Promise.all([step('admin', d, 'issue'), step('admin', d, 'issue')])
  assert.equal(left.folio, 'RDI-015')
  assert.deepEqual(left.events.at(-1)?.emission?.precedence, [clause])
  assert.deepEqual(left.versions, d.versions)
  assert.deepEqual(left.additionalPrecedence, [clause])
  assert.equal(right.folio, left.folio)
  const first = await download(field, 'rdi', d.id)
  assert.ok(first.bytes.byteLength > 500)
  const { inspectPdf } = await import('../server/pdf')
  const cover = (await inspectPdf(first.bytes, 1)).text.replace(/\s+/g, ' ')
  assert.match(cover, /NOTA DE PRELACIÓN DOCUMENTAL/)
  assert.match(cover, /EETT Rev\./)
  assert.match(cover, /20-02-2027/)
  await upload('A-103', '06')
  await assert.rejects(() => step('field', a), /fuente/)
  await assert.rejects(() => step('field', a, 'justify', justify), /revisión/)
  const history = lookup(await work(), d.id)
  await assert.rejects(
    () => request('admin', 'deleteClosed', { id: d.issueId, draft: { id: d.id, version: d.version } }),
    /cerrados sin emisión/,
  )
  await assert.rejects(
    () => request('admin', 'deleteClosed', { id: d.issueId, draft: null }),
    /cerrados sin emisión/,
  )
  assert.equal(history.alerts.length, 0)
  assert.deepEqual(history.content.sources.find((s) => s.code === 'A-103')?.rev, '04')
  assert.deepEqual((await download(field, 'rdi', d.id)).bytes, first.bytes)
  await assert.rejects(
    () => step('admin', history, 'save', { content: { ...history.content, subject: 'Alteración' } }),
    /permiso/,
  )
  await closeLocal()
  const search = await request('field', 'split', {
    text: '¿Se emitió alguna consulta sobre la luz libre de V-01 en el baño del departamento 304?',
    requestId: crypto.randomUUID(),
  })
  const id = search.ids![0]
  const result = await request('field', 'analyze', { id })
  assert.equal(result.issues.find((x) => x.id === id)?.finding?.match?.folio, 'RDI-015')
  assert.deepEqual((await download(field, 'rdi', d.id)).bytes, first.bytes)
})

test('Dos consultas manuales en lugares distintos generan PDF y circuitos independientes', async () => {
  const w = await request('field', 'split', {
    requestId: crypto.randomUUID(),
    text: 'En el departamento 304 el ducto de ventilación cruza con la viga V-12. En el departamento 502 el ancho del vano V-01 es incierto.',
  })
  assert.equal(w.ids?.length, 2)
  const [first, second] = await Promise.all(
    w.ids!.map(async (id) => {
      const result = await request('field', 'create', { id })
      return proposal(lookup(result, result.focus!))
    }),
  )
  assert.match(first.content.location, /304/)
  assert.match(second.content.location, /502/)
  assert.equal(second.content.sources.length, 0)
  const returned = await step('office', await step('field', first), 'return', {
    reason: 'Aclarar recorrido del ducto.',
  })
  assert.equal(lookup(await work(), second.id).state, 'draft')
  const corrected = await step('field', returned, 'save', {
    content: { ...returned.content, subject: 'Cruce del ducto de ventilación con viga V-12' },
  })
  async function issue(r: Rdi) {
    const approved = await step('admin', await step('office', await step('field', r)))
    return step('admin', approved, 'issue')
  }
  const [a, b] = await Promise.all([issue(corrected), issue(second)])
  assert.notEqual(a.folio, b.folio)
  assert.deepEqual(
    a.signatures.map((s) => s.version),
    [3, 3, 3],
  )
  assert.deepEqual(
    b.signatures.map((s) => s.version),
    [2, 2, 2],
  )
  const { inspectPdf } = await import('../server/pdf')
  for (const r of [a, b]) {
    const pdf = await download(field, 'rdi', r.id)
    const page = await inspectPdf(pdf.bytes, 1)
    assert.match(page.text, r === a ? /304/ : /502/)
    assert.doesNotMatch(page.text, r === a ? /502/ : /304/)
  }
})

test('Seguimiento posterior, con permisos, historial por registro y emisión inmutable', async () => {
  const session = { siteId: 'robles', userId: 'office' }
  let r = await single('office')
  const follow = {
    answer: 'Respuesta de ejemplo',
    responder: 'Oficina de proyectos',
    date: '2027-02-01',
    outcome: 'Cumple',
  }
  const annotate = (role: Role, current: Rdi, record = follow) =>
    request(role, 'follow', { id: current.id, events: current.events.length, follow: record })
  await assert.rejects(annotate('admin', r), /después de emitir/)
  r = await step('office', r, 'save', {
    content: {
      ...r.content,
      question: '¿Qué ancho corresponde?',
      form: { priority: 'Media', contract: 'Contrato principal', impacts: ['Plazo'] },
    },
  })
  r = await step('office', r)
  r = await step('admin', r)
  r = await step('admin', r, 'issue')
  assert.equal(r.content.form?.priority, 'Media')
  assert.deepEqual(r.events.at(-1)?.emission, { priority: 'Alta', required: '2027-02-20' })
  const bytes = (await download(session, 'rdi', r.id)).bytes
  await assert.rejects(download(session, 'follow', r.id), /seguimiento/)
  await assert.rejects(annotate('field', r), /permiso/)
  const first = lookup(await annotate('office', r), r.id)
  assert.equal(first.events.at(-1)?.follow?.answer, follow.answer)
  await assert.rejects(annotate('admin', r, { ...follow, answer: 'otra' }), /actualizó/)
  const second = lookup(await annotate('admin', first, { ...follow, answer: 'Segunda constancia' }), r.id)
  assert.equal(second.events.at(-2)?.follow?.answer, follow.answer)
  assert.equal(second.events.at(-1)?.by.role, 'admin')
  assert.deepEqual(second.signatures, r.signatures)
  assert.deepEqual(second.versions, r.versions)
  assert.equal(second.folio, r.folio)
  assert.deepEqual((await download(session, 'rdi', r.id)).bytes, bytes)
  assert.notDeepEqual((await download(session, 'follow', r.id)).bytes, bytes)
})
