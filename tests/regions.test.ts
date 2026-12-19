import test from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { inspectPdf } from '../server/pdf'
import { ocrZoom, spatialIndex } from '../server/regions'

test('La carátula no suplanta al detalle y el orden no depende del número de ventana', () => {
  const rows = [
    { x: 0.9, y: 0.9, text: 'CONTENIDO' },
    { x: 0.89, y: 0.92, text: 'Detalle de tubos' },
    { x: 0.4, y: 0.5, text: 'Tub acero ø' },
    { x: 0.41, y: 0.51, text: '25 mm' },
    { x: 0.3, y: 0.23, text: 'V8' },
    { x: 0.52, y: 0.23, text: 'V3' },
  ]
  const { regions } = spatialIndex(rows, [], 'Material y diámetro de tubos')
  assert.match(regions[0].text, /25 mm/)
  assert.doesNotMatch(regions[0].text, /CONTENIDO/)
  assert.match(spatialIndex(rows, [], 'rótulo de plano').regions[0].text, /CONTENIDO/)
  assert.match(spatialIndex(rows, ['V3', 'V8'], 'tubos').regions[0].text, /V8 .* V3/)
  assert.deepEqual(spatialIndex(rows, [], '').regions, [])
})

test('La caché separa contenido y recortes, sin filtrar etiquetas al cambiar la consulta', async () => {
  const doc = await PDFDocument.create()
  const page = doc.addPage([500, 500])
  page.drawText('Pavimento', { x: 30, y: 450, size: 12 })
  page.drawText('Escalera', { x: 350, y: 50, size: 12 })
  const bytes = await doc.save()
  const view = await inspectPdf(bytes, 1, undefined, [], 'Escalera')
  assert.match(view.regions[0].text, /Escalera/)
  const other = await inspectPdf(bytes, 1, undefined, [], 'Pavimento')
  assert.match(other.regions[0].text, /Pavimento/)
  assert.doesNotMatch(other.regions[0].text, /Escalera/)
  assert.equal(other.image, view.image)
  const crop = await inspectPdf(bytes, 1, view.focus, [], 'Pavimento')
  assert.notEqual(crop.image, view.image)
  assert.equal(crop.text, '')
  assert.deepEqual(crop.regions, [])
  const next = await PDFDocument.create()
  next.addPage([500, 500]).drawText('Columna', { x: 175, y: 360, size: 10 })
  const revision = await inspectPdf(await next.save(), 1, undefined, [], 'Columna')
  assert.ok(revision.image !== view.image)
  assert.match(revision.regions[0].text, /Columna/)
  assert.equal(await ocrZoom('invalid'), '')
})

test(
  'OCR independiente de rótulos con recorte local',
  { skip: process.env.RDIF_TEST_OCR !== '1' },
  async () => {
    const doc = await PDFDocument.create()
    doc.addPage([500, 500]).drawText('Interruptor triple 7/41', { x: 40, y: 100, size: 14 })
    const view = await inspectPdf(await doc.save(), 1, [0, 0.7, 0.6, 0.25])
    assert.match(await ocrZoom(view.image), /Interruptor triple 7\/41/i)
  },
)
