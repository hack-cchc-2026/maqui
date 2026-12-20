import { PDFDocument } from 'pdf-lib'
import test from 'node:test'
import { workflowFixture } from './workflow-fixture'
import assert from 'node:assert/strict'
import { scoped } from '../server/db'
import { workspace } from '../server/repository'
import { download } from '../server/service'
import { command } from '../server/input'

const { request, field, work, step, single, proposal } = workflowFixture()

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
