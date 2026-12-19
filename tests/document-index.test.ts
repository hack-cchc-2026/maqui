import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PDFDocument } from 'pdf-lib'
import { readFile } from 'node:fs/promises'
import { indexPdf, searchPages } from '../server/document-index'

test('El índice respeta página física, revisión por contenido y aislamiento de resultados', async () => {
  const doc = await PDFDocument.create()
  doc.addPage().drawText('Memoria de obras')
  const p = doc.addPage()
  p.drawText('5.2 Perfil tubular')
  const first = await doc.save()
  const a = await indexPdf(first)
  assert.equal(a[1].page, 2)
  assert.match(a[1].text, /tubular/)
  a[1].text = 'mutado'
  assert.match((await indexPdf(first))[1].text, /tubular/)
  doc.addPage().drawText('5.3 Pavimentos')
  const b = await indexPdf(await doc.save())
  assert.equal(searchPages(b, '5.3', 1)[0].page, 3)
  assert.equal((await indexPdf(first)).length, 2)
  assert.deepEqual(await indexPdf(Buffer.from('NO PDF')), [])
})

test('La búsqueda pondera partidas frente a índice, conceptos de obra y códigos normalizados', () => {
  const pages = [
    { page: 1, text: '1.2 Ventana V-08 ........ 3\n1.3 Ventana V-11 ........... 4' },
    { page: 2, text: '1.1 Hormigón de fundaciones G-25' },
    { page: 3, text: '1.2 Ventana V8\nAluminio' },
    { page: 4, text: '1.3 Ventana V11\nMadera' },
  ]
  assert.equal(searchPages(pages, 'V-08', 1)[0].page, 3)
  assert.equal(searchPages(pages, 'cimiento de concreto', 1)[0].page, 2)
  assert.equal(searchPages(pages, 'ventanas V11', 1)[0].page, 4)
  assert.deepEqual(searchPages(pages, '', 1), [])
  assert.deepEqual(searchPages(pages, 'porton', 1), [])
})
test(
  'Si no hay texto, OCR local permite encontrar el rótulo del plano raster',
  { skip: process.env.RDIF_TEST_OCR !== '1' },
  async () => {
    const pages = await indexPdf(await readFile('fixtures/A-103-05.pdf'))
    assert.ok(pages[0].ocr)
    assert.match(pages[0].text, /ARQUITECTURA/i)
  },
)
