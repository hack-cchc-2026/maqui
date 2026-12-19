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
  await chooser.setInputFiles([...files, files[0]])
  await modal.getByText(/repetidos en esta carga/).waitFor({ timeout: 60000 })
  assert.equal((await page.request.get(kit.url + '/api/work').then((r) => r.json())).docs.length, 0)
  await modal.getByRole('button', { name: 'Quitar A-103-05.pdf' }).last().click()
  const rows = modal.locator('fieldset').filter({ has: page.locator('strong.grow') })
  const field = (i, name) => rows.nth(i).getByLabel(name, { exact: true })
  assert.equal(await field(0, 'Tipo de documento').inputValue(), 'Plano')
  assert.equal(await field(1, 'Tipo de documento').inputValue(), 'Normativa')
  assert.match(await rows.nth(2).innerText(), /OCR local/)
  assert.equal(await field(2, 'Tipo de documento').inputValue(), 'Especificaciones técnicas')
  await field(2, 'Código').fill('ET-001')
  assert.equal(await field(1, 'Revisión').inputValue(), 'SR')
  await modal.getByLabel('Revisiones sin identificar').fill('A')
  await click('Aplicar a pendientes')
  assert.equal(await field(0, 'Revisión').inputValue(), '05')
  assert.equal(await field(1, 'Revisión').inputValue(), 'A')
  await page.screenshot({ path: kit.out + '/bulk.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await page.screenshot({ path: kit.out + '/bulk-mobile.png' })
  await click('Guardar (3)')
  await modal.waitFor({ state: 'hidden' })
  const w = await page.request.get(kit.url + '/api/work').then((r) => r.json())
  assert.equal(w.docs.length, 3)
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
