import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { controls, harness } from './harness.mjs'

const kit = await harness('offline', { fixtures: true })
let p
try {
  await kit.launch()
  p = await kit.page()
  const { click, profile, btn } = controls(p)
  await click('Documentación')
  await click('Plantilla de RDI')
  assert.equal(await btn('Subir plantilla').count(), 0)
  await click('Cerrar')
  await profile('Valentina Rojas')
  await click('Documentación')
  await click('Plantilla de RDI')
  await click('Subir plantilla')
  const pdf = await PDFDocument.create()
  pdf.addPage().drawText('Empresa de prueba', { x: 40, y: 800 })
  await p.locator('dialog input[type=file]').setInputFiles({
    name: 'Constructora.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  })
  await p.getByLabel('Estilo de redacción').selectOption('direct')
  await p.getByLabel('Campo que vas a ubicar').selectOption('subject')
  const canvas = p.locator('dialog canvas')
  await canvas.scrollIntoViewIfNeeded()
  const b = await canvas.boundingBox()
  for (const y of [0.15, 0.45]) {
    await p.mouse.move(b.x + b.width * 0.1, b.y + b.height * y)
    await p.mouse.down()
    await p.mouse.move(b.x + b.width * 0.9, b.y + b.height * (y + 0.14), { steps: 6 })
    await p.mouse.up()
  }
  await p.screenshot({ path: kit.out + '/plantilla.png' })
  await click('Guardar plantilla')
  await p.locator('dialog').waitFor({ state: 'hidden' })
  await click('Plantilla de RDI')
  await p.getByText('Constructora · Breve y directo').waitFor()
  const state = async () => (await p.request.get(kit.url + '/api/work')).json()
  assert.deepEqual(
    (await state()).template.boxes.map((b) => b.field),
    ['subject', 'question'],
  )
  await p.reload()
  await click('Documentación')
  await click('Plantilla de RDI')
  p.once('dialog', (d) => d.accept())
  await click('Usar formato estándar')
  await btn('Subir plantilla').waitFor()
  assert.equal((await state()).template, undefined)
  console.log('Plantilla opcional, permisos, arrastre, persistencia y retorno al estándar verificados')
} catch (e) {
  if (p) console.error((await p.locator('body').innerText()).slice(-900))
  throw e
} finally {
  await kit.close()
}
