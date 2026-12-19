import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { controls, harness } from './harness.mjs'

const siteName = 'Ampliación del taller de mantenimiento y bodegas de la planta industrial'
const metadata = {
  code: 'TAL-01',
  rev: '01',
  title: 'Planta del taller',
  type: 'Plano',
  discipline: 'Arquitectura',
}
const examples =
  /Edificio Los Robles|Conjunto Parque Sur|Camila Soto|Diego Muñoz|Valentina Rojas|\bA-103\b|RDI-014|Ancho del vano V-01|Usar ejemplo|Ejemplos de investigación/i
const pdf = await PDFDocument.create()
pdf.addPage().drawText('TAL-01 - Planta del taller', { x: 40, y: 720, size: 20 })
const buffer = Buffer.from(await pdf.save())
const kit = await harness('offline')
let page
async function work() {
  const response = await page.request.get(kit.url + '/api/work')
  assert.equal(response.status(), 200)
  const state = await response.json()
  assert.equal(state.mode, 'demo')
  assert.equal(state.ai, 'demo')
  assert.doesNotMatch(JSON.stringify(state), examples)
  assert.doesNotMatch(await page.locator('body').innerText(), examples)
  return state
}
async function workspace() {
  await page.locator('header').getByText(siteName).waitFor()
  const state = await work()
  assert.equal(state.site.name, siteName)
  assert.deepEqual(state.sites, [state.site])
  assert.deepEqual(state.rdis, [])
  assert.deepEqual(state.issues, [])
  return state
}
async function verifyDocument(siteId, docId) {
  const { click } = controls(page)
  await click('Documentación')
  await page.locator('.listrow').filter({ hasText: metadata.title }).waitFor()
  const state = await workspace()
  assert.equal(state.site.id, siteId)
  assert.deepEqual(state.docs, [{ id: docId, ...metadata, pages: 1, current: true }])
  const response = await page.request.get(kit.url + '/api/file?doc=' + encodeURIComponent(docId))
  assert.equal(response.status(), 200)
  assert.deepEqual(await response.body(), buffer)
}

try {
  await kit.launch()
  page = await kit.page()
  const { click, field } = controls(page)
  const name = page.locator('input[name=name]')
  await name.waitFor()
  const { model, ...initial } = await work()
  assert.equal(typeof model, 'string')
  assert.deepEqual(initial, { needsSite: true, mode: 'demo', ai: 'demo' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('summary').click()
  await page.locator('input[name=office]').fill('Coordinación de obra')
  await name.fill(siteName)
  await click('Crear obra')
  await page.getByRole('heading', { name: 'Documentación', exact: true }).waitFor()
  const created = await workspace()
  assert.deepEqual(created.docs, [])
  assert.equal(created.user.name, 'Coordinación de obra')
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await click('Cargar documentos')
  await page.locator('dialog input[type=file]').setInputFiles({
    name: 'TAL-01 Plano de arquitectura.pdf',
    mimeType: 'application/pdf',
    buffer,
  })
  assert.equal(await page.locator('dialog input[name=code]').inputValue(), 'TAL-01')
  assert.equal(await page.locator('dialog input[name=rev]').inputValue(), 'SR')
  assert.equal(await page.locator('dialog input[name=type]').inputValue(), 'Plano')
  assert.equal(await page.locator('dialog input[name=discipline]').inputValue(), 'Arquitectura')
  assert.equal((await work()).docs.length, 0)
  for (const [key, value] of Object.entries(metadata))
    await page.locator('dialog input[name=' + key + ']').fill(value)
  await click('Guardar (1)')
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await page.locator('.listrow').filter({ hasText: metadata.title }).waitFor()
  const saved = await workspace()
  assert.equal(saved.docs.length, 1)
  const docId = saved.docs[0].id

  await page.reload()
  await click('Nueva investigación')
  await field('Observación de terreno').waitFor()
  assert.doesNotMatch(await page.locator('body').innerText(), examples)
  await verifyDocument(created.site.id, docId)

  await page.context().close()
  await kit.stop()
  await kit.launch()
  page = await kit.page()
  await verifyDocument(created.site.id, docId)
  console.log('Obra sin ejemplos y PDF original verificados tras recargar y reiniciar.')
} catch (error) {
  if (page && !page.isClosed()) await page.screenshot({ path: kit.out + '/empty-error.png', fullPage: true })
  throw error
} finally {
  await kit.close()
}
