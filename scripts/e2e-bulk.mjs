import { harness, controls } from './harness.mjs'
import { PDFDocument } from 'pdf-lib'
import { createCanvas } from '@napi-rs/canvas'
import assert from 'node:assert/strict'

async function sample(name, text, scan = false, pages = 1) {
  const pdf = await PDFDocument.create()
  const page = pdf.addPage([1100, 600])
  if (scan) {
    const canvas = createCanvas(1100, 600)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, 1100, 600)
    ctx.fillStyle = 'black'
    ctx.font = 'bold 46px sans-serif'
    ctx.fillText(text, 50, 130)
    const image = await pdf.embedPng(canvas.toBuffer('image/png'))
    page.drawImage(image, { x: 0, y: 0, width: 1100, height: 600 })
  } else page.drawText(text, { x: 40, y: 460, size: 28 })
  for (let i = 1; i < pages; i++) pdf.addPage()
  return { name, mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) }
}

const files = await Promise.all([
  sample('A-103-05.pdf', 'PLANO DE ARQUITECTURA'),
  sample('NCh433.pdf', 'NCh433 Norma Chilena Oficial'),
  sample('documento.pdf', 'ESPECIFICACIONES TECNICAS', true, 107),
])
const kit = await harness('offline')
let page
try {
  await kit.launch()
  page = await kit.page()
  const { click } = controls(page)
  await page.locator('input[name=name]').fill('Revisión del catálogo')
  await click('Crear obra')
  await click('Cargar documentos')
  const modal = page.locator('dialog')
  const chooser = modal.locator('input[type=file]')
  const rows = modal.getByRole('table', { name: 'Documentos seleccionados' }).locator('tbody')
  const field = (i, name) => rows.nth(i).getByLabel(name, { exact: true })
  const toggle = (i) => rows.nth(i).locator('th button')
  const named = ['A1', 'A2', 'C1', 'C2']
  await chooser.setInputFiles(
    await Promise.all(
      named.map((code) =>
        sample(
          'ARQ_' + code + ' Plano-Detalle-.pdf',
          'LAMINA ' + code + (code === 'A1' ? '  REV. 01' : '  FORMATO A1'),
        ),
      ),
    ),
  )
  const saveBatch = modal.getByRole('button', { name: 'Guardar (4)' })
  await saveBatch.waitFor()
  assert.deepEqual(
    await modal.locator('input[name=code]').evaluateAll((nodes) => nodes.map((n) => n.value)),
    ['ARQ-A1', 'ARQ-A2', 'ARQ-C1', 'ARQ-C2'],
  )
  assert.deepEqual(await modal.locator('input[name=rev]').evaluateAll((nodes) => nodes.map((n) => n.value)), [
    '01',
    '0',
    '0',
    '0',
  ])
  assert.ok(await saveBatch.isEnabled())
  assert.equal(await rows.count(), 4)
  assert.equal(await modal.getByRole('columnheader', { name: 'Archivo' }).count(), 0)
  assert.ok(await field(0, 'Título').isEditable())
  const bounds = await modal.getByRole('region').boundingBox()
  for (const row of await rows.all()) {
    const box = await row.boundingBox()
    assert.ok(box.height <= 68 && box.y + box.height <= bounds.y + bounds.height)
  }
  await toggle(1).press('Enter')
  await rows
    .nth(1)
    .getByText(/Se sugiere 0/)
    .waitFor()
  await toggle(1).press('Enter')
  assert.ok(
    await rows
      .nth(1)
      .getByText(/Se sugiere 0/)
      .isHidden(),
  )
  await modal.locator('input[name=code]').first().fill('A-11')
  await field(1, 'Especialidad').fill('Estructuras')
  assert.equal(await field(1, 'Código').inputValue(), 'EST-A2')
  await click('Editar en conjunto')
  await modal.locator('fieldset').getByLabel('Especialidad').fill('Arquitectura')
  await click('Aplicar a pendientes')
  assert.equal(await field(1, 'Código').inputValue(), 'ARQ-A2')
  await chooser.setInputFiles(await sample('ARQ_A3 Plano.pdf', 'LÁMINA: C4'))
  await modal.getByText(/Códigos distintos/).waitFor()
  assert.equal(await modal.locator('input[name=code]').first().inputValue(), 'A-11')
  assert.equal(await modal.locator('input[name=code]').last().inputValue(), '')
  assert.ok(await modal.getByRole('button', { name: 'Guardar (5)' }).isDisabled())
  await click('Cerrar')
  await click('Cargar documentos')
  await chooser.setInputFiles([...files, files[0]])
  await modal.getByText(/repetidos en esta carga/).waitFor({ timeout: 60000 })
  assert.equal((await page.request.get(kit.url + '/api/work').then((r) => r.json())).docs.length, 0)
  await modal.getByRole('button', { name: 'Quitar A-103-05.pdf' }).last().click()
  assert.equal(await field(0, 'Tipo de documento').inputValue(), 'Plano')
  assert.equal(await field(1, 'Tipo de documento').inputValue(), 'Normativa')
  await toggle(2).click()
  assert.match(await rows.nth(2).innerText(), /OCR local/)
  await toggle(2).click()
  assert.equal(await field(2, 'Tipo de documento').inputValue(), 'Especificaciones técnicas')
  await field(2, 'Código').fill('ET-001')
  assert.equal(await field(1, 'Revisión').inputValue(), '0')
  await click('Editar en conjunto')
  await modal.getByLabel('Revisiones sin identificar').fill('A')
  await click('Aplicar a pendientes')
  assert.equal(await field(0, 'Revisión').inputValue(), '05')
  assert.equal(await field(1, 'Revisión').inputValue(), 'A')
  await page.screenshot({ path: kit.out + '/bulk.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth))
  assert.ok(await field(0, 'Código').isVisible())
  assert.ok(await field(0, 'Revisión').isVisible())
  assert.ok(await field(0, 'Título').isEditable())
  assert.ok(await field(0, 'Especialidad').isHidden())
  await toggle(0).click()
  assert.ok(await field(0, 'Especialidad').isVisible())
  await field(0, 'Título').fill('Planta de arquitectura')
  await toggle(0).click()
  assert.equal(await field(0, 'Título').inputValue(), 'Planta de arquitectura')
  assert.ok(await modal.getByRole('region').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await page.screenshot({ path: kit.out + '/bulk-mobile.png' })
  await click('Guardar (3)')
  await modal.waitFor({ state: 'hidden' })
  const w = await page.request.get(kit.url + '/api/work').then((r) => r.json())
  assert.equal(w.docs.length, 3)
  assert.equal(w.docs.find((d) => d.code === 'ARQ-A-103').title, 'Planta de arquitectura')
  assert.equal(w.docs.find((d) => d.code === 'ET-001').pages, 107)
  assert.equal(w.docs.find((d) => d.code === 'ET-001').type, 'Especificaciones técnicas')
  await click('Cargar documentos')
  await chooser.setInputFiles(await sample('E-901-02.pdf', 'PLANO DE FUNDACIONES REV. 03'))
  assert.equal(await field(0, 'Revisión').inputValue(), '')
  assert.ok(await modal.getByRole('button', { name: 'Guardar (1)' }).isDisabled())
  await click('Cerrar')
  await click('Filtros')
  await page.getByLabel('Tipo de documento', { exact: true }).selectOption('Normativa')
  assert.equal(await page.locator('.listrow').count(), 1)
  console.log('Lote, OCR, duplicados, edición, guardado y filtro verificados.')
} catch (e) {
  if (page) await page.screenshot({ path: kit.out + '/bulk-error.png' })
  throw e
} finally {
  await kit.close()
}
