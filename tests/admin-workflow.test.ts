import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { closeLocal, scoped } from '../server/db'
import { command } from '../server/input'
import { download, execute, type ResponseData } from '../server/service'
import { inspectPdf } from '../server/pdf'
import { advance, responsible } from '../server/workflow'
import { task } from '../app/common'
import type { Role, Rdi } from '../lib/types'

let dir: string
before(async () => {
  process.env.RDIF_MODE = 'demo'
  process.env.RDIF_AI = 'demo'
  process.env.RDIF_TEST_FIXTURES = '1'
  dir = await mkdtemp(join(tmpdir(), 'rdif-admin-'))
  process.env.RDIF_DATA_DIR = dir
})
after(async () => {
  await closeLocal()
  await rm(dir, { recursive: true, force: true })
})
const text = 'El vano V-01 tiene anchos diferentes en arquitectura y estructuras.'
const admin = { userId: 'admin', siteId: 'robles' }
function request(userId: Role, action: string, body: object = {}) {
  const session = { ...admin, userId }
  return execute(session, command.parse({ ...session, action, ...body }))
}
const start = async (role: Role = 'admin') =>
  (await request(role, 'split', { text, requestId: crypto.randomUUID() })).ids![0]
const get = (w: ResponseData, id = w.focus) => w.rdis.find((r) => r.id === id)!
async function step(role: Role, r: Rdi, action: string, body: object = {}) {
  const fields = action === 'issue' ? { emission: { priority: 'Alta', required: '2027-02-20' } } : {}
  return get(
    await request(role, action, { id: r.id, state: r.state, version: r.version, ...fields, ...body }),
    r.id,
  )
}
const edit = (role: Role, r: Rdi, question: string) =>
  step(role, r, 'save', { content: { ...r.content, question } })

test('La derivación es atómica, conserva al autor e incorpora solo la propuesta verificada de ese intento', async () => {
  const id = await start(),
    attemptId = crypto.randomUUID()
  const w = await request('admin', 'analyze', { id, attemptId })
  const finding = w.issues.find((i) => i.id === id)!.finding!
  assert.equal(finding.outcome, 'new')
  await assert.rejects(request('admin', 'create', { id, attemptId, forward: true }), /resultado/)
  // The offline fixture has no second reader. Simulate a stored successful verification.
  await scoped(admin, true, ({ q }) =>
    q(
      "update rdif.issues set finding=jsonb_set(finding,'{verified}','true'::jsonb) where site_id=$1 and id=$2",
      [admin.siteId, id],
    ),
  )
  await assert.rejects(request('admin', 'create', { id, attemptId: crypto.randomUUID() }), /resultado/)
  const [a, b] = await Promise.all(
    [1, 2].map(() => request('admin', 'create', { id, attemptId, forward: true })),
  )
  const r = get(a)
  assert.equal(a.focus, b.focus)
  assert.equal(r.state, 'office')
  assert.equal(r.author.id, 'admin')
  assert.equal(r.content.question, finding.question)
  assert.deepEqual(
    r.content.sources,
    finding.sources.filter((s) => s.kind === 'used'),
  )
  assert.ok(r.content.sources.length > 0)
  assert.equal(r.signatures.length, 0)
  assert.deepEqual(
    get(b).events.map((e) => e.action),
    ['Creación', 'Derivación a Oficina Técnica'],
  )
  for (const m of a.members) {
    assert.equal(task(r, m), m.role === 'office')
    assert.equal(responsible(r, m), task(r, m))
  }
  await assert.rejects(step('admin', r, 'sign'), /permiso/)
  await assert.rejects(edit('field', r, '¿Cambiar?'), /permiso/)
  const updated = await edit('office', r, '¿Qué ancho corresponde al vano V-01?')
  assert.equal(updated.state, 'office')
  await assert.rejects(step('office', r, 'sign'), /versión/)
  const reviewed = await step('office', updated, 'sign')
  assert.equal(reviewed.state, 'admin')
  const approved = await step('admin', reviewed, 'sign')
  assert.equal(approved.state, 'approved')
  const revised = await edit('admin', approved, '¿Qué ancho rige para el vano V-01?')
  assert.equal(revised.state, 'draft')
  assert.equal(revised.signatures.length, 0)
  assert.equal(revised.events.filter((e) => e.action === 'Firma').length, 2)
  await assert.rejects(step('admin', revised, 'sign'), /permiso/)
  await assert.rejects(step('admin', revised, 'issue'), /permiso/)
  const office = await step('admin', revised, 'forward')
  const signed = await step('office', office, 'sign')
  const final = await step('admin', signed, 'sign')
  const input = {
    ...admin,
    action: 'issue',
    emission: { priority: 'Alta', required: '2027-02-20' },
    id: final.id,
    state: final.state,
    version: final.version,
  } as const
  assert.throws(
    () =>
      advance(
        { ...final, signatures: final.signatures.slice(1) },
        a.user,
        input,
        w.issues.find((i) => i.id === id)!,
        'RDI-123',
      ),
    /independiente/,
  )
  const issued = await step('admin', final, 'issue')
  assert.equal(issued.state, 'issued')
  assert.deepEqual(
    issued.signatures.map((s) => [s.by.role, s.version]),
    [
      ['office', issued.version],
      ['admin', issued.version],
    ],
  )
  const pdf = await download(admin, 'rdi', issued.id)
  const page = (await inspectPdf(pdf.bytes, 1)).text.replace(/\s+/g, ' ')
  assert.match(page, /Administrador de obra/)
  assert.ok(page.includes(issued.author.name))
  for (const signature of issued.signatures) assert.ok(page.includes(signature.by.name))
  assert.ok(!page.includes(a.members.find((m) => m.role === 'field')!.name))
})

test('Administración prepara y corrige su borrador, Oficina revisa o devuelve sin suplantar al autor', async () => {
  const id = await start()
  const draft = get(await request('admin', 'create', { id }))
  await assert.rejects(step('admin', draft, 'sign'), /permiso/)
  await assert.rejects(step('office', draft, 'forward'), /permiso/)
  const office = await step('admin', draft, 'forward')
  await assert.rejects(step('office', office, 'sign'), /consulta formal/)
  const returned = await step('office', office, 'return', { reason: 'Falta consulta' })
  assert.equal(returned.state, 'returned')
  await assert.rejects(step('admin', returned, 'forward'), /corrección/)
  const corrected = await edit('admin', returned, '¿Qué ancho corresponde al vano V-01?')
  const sent = await step('admin', corrected, 'forward')
  const reviewed = await step('office', sent, 'sign')
  const again = await step('admin', reviewed, 'return', { reason: 'Verificar el eje' })
  assert.equal(again.state, 'office')
  assert.equal(again.signatures.length, 0)
  await assert.rejects(step('office', again, 'sign'), /corrección/)
  const revised = await edit('office', again, '¿Qué ancho corresponde al vano V-01 entre los ejes B y C?')
  assert.equal((await step('office', revised, 'sign')).state, 'admin')
})

test('Solo Administración puede derivar y se necesita una Oficina activa en la obra', async () => {
  const own = await start('field')
  await assert.rejects(request('field', 'create', { id: own, forward: true }), /permiso/)
  await assert.rejects(request('admin', 'create', { id: own, forward: true }), /disponible/)
  const id = await start()
  await scoped(admin, true, ({ q }) =>
    q("update rdif.members set active=false where site_id=$1 and role='office'", [admin.siteId]),
  )
  await assert.rejects(request('admin', 'create', { id, forward: true }), /integrante activo/)
  const draft = get(await request('admin', 'create', { id }))
  assert.equal(draft.state, 'draft')
  await assert.rejects(step('admin', draft, 'forward'), /integrante activo/)
})

test('Un dictamen de altura anterior al control de eje exige investigar otra vez y conserva el original', async () => {
  const w = await request('admin', 'split', {
    text: 'Diferencia en la altura del cerco según el plano y las especificaciones.',
    requestId: crypto.randomUUID(),
  })
  const id = w.ids![0]
  const plan = w.docs.find((d) => d.current && d.type === 'Plano')!
  const attemptId = crypto.randomUUID()
  const result = {
    outcome: 'new',
    verified: true,
    attemptId,
    summary: 'Lectura anterior',
    question: '¿Qué altura corresponde?',
    actions: [],
    pending: '',
    sources: [
      {
        docId: plan.id,
        page: 1,
        rev: plan.rev,
        code: plan.code,
        kind: 'used',
        note: 'Lectura sin comprobación del eje.',
      },
    ],
  }
  await scoped(admin, true, ({ q }) =>
    q('update rdif.issues set finding=$1::text::jsonb where site_id=$2 and id=$3', [
      JSON.stringify(result),
      admin.siteId,
      id,
    ]),
  )
  const fresh = await request('admin', 'split', {
    text: 'Otro asunto de prueba',
    requestId: crypto.randomUUID(),
  })
  const previous = fresh.issues.find((i) => i.id === id)!.finding!
  assert.equal(previous.outcome, 'review')
  assert.equal(previous.sources[0].kind, 'consulted')
  assert.equal(previous.verified, undefined)
  await assert.rejects(request('admin', 'create', { id, attemptId }), /resultado/)
  const saved = await scoped(admin, false, ({ q }) =>
    q<{ finding: unknown }>('select finding from rdif.issues where site_id=$1 and id=$2', [admin.siteId, id]),
  )
  assert.deepEqual(saved[0].finding, result)
})
