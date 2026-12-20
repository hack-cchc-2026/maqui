import { PDFDocument } from 'pdf-lib'
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { closeLocal, scoped } from '../server/db'
import { workspace } from '../server/repository'
import { download, execute } from '../server/service'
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

test('Plantilla por obra, acceso, conservación del formato y emisión', async () => {
  const pdf = await PDFDocument.create()
  pdf.addPage()
  const file = new File([new Uint8Array(await pdf.save())], 'obra.pdf', { type: 'application/pdf' })
  const payload = {
    file,
    name: 'Formato de prueba',
    style: 'direct',
    previous: '',
    boxes: JSON.stringify([
      { field: 'subject', rect: [0, 0, 1, 0.2] },
      { field: 'question', rect: [0, 0.3, 1, 0.4] },
    ]),
  }
  const initial = await work()
  await assert.rejects(() => request('office', 'template', payload), /permiso/)
  await assert.rejects(() => request('field', 'template', payload), /permiso/)
  assert.throws(() =>
    command.parse({ ...field, ...payload, action: 'template', boxes: payload.boxes.replace('0.3', '0.1') }),
  )
  const w = await request('admin', 'template', payload)
  assert.deepEqual(w.docs, initial.docs)
  assert.equal(w.template?.name, payload.name)
  assert.equal((await scoped({ userId: 'admin', siteId: 'sur' }, false, workspace)).template, undefined)
  await assert.rejects(() => request('admin', 'template', payload), /cambió/)
  let r = await proposal(await single('office'))
  const previous = w.template!.id
  await assert.rejects(() => request('office', 'standard', { previous }), /permiso/)
  const reset = await request('admin', 'standard', { previous })
  assert.equal(reset.template, undefined)
  assert.equal(reset.issues.find((i) => i.id === r.issueId)?.template?.id, previous)
  const session = { siteId: 'robles', userId: 'office' }
  const preview = await download(session, 'preview', r.id)
  assert.ok((await PDFDocument.load(preview.bytes)).getPageCount() > 1)
  r = await step('office', r)
  r = await step('admin', r)
  r = await step('admin', r, 'issue')
  const issued = await download(session, 'rdi', r.id)
  assert.ok((await PDFDocument.load(issued.bytes)).getPageCount() > 1)
  const next = await single()
  assert.equal((await work()).issues.find((i) => i.id === next.issueId)?.template, undefined)
})
