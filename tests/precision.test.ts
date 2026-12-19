import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, degrees } from 'pdf-lib'
import { checkBounds, citeQuestion } from '../server/precision'
import { cachedRaster, inspectPdf } from '../server/pdf'
import { highlights } from '../server/regions'
import { checkReadings } from '../server/dimensions'
import { requestView, viewHeader } from '../lib/raster'
import type { Rect, Source } from '../lib/types'
const plan: Source = { docId: 'a', code: 'L-11', rev: '02', page: 1, kind: 'used', note: 'Pendiente 5 %' }
const spec: Source = { ...plan, code: 'ET-20', docId: 'b', page: 8, note: 'Partida 2.3.4, máximo 5 %' }
const originals = ['Pendiente 5 %', '2.3.4 Pendiente máxima de 5%'].map((native) => ({
  native,
  ocr: '',
  images: [],
}))
test('Un límite solo se atribuye a la fuente que lo establece', () => {
  assert.match(checkBounds([plan, spec], originals, 'L-11 indica como máximo 5 %')!, /L-11/)
  assert.equal(checkBounds([plan, spec], originals, 'En la partida se limita la pendiente.'), undefined)
  for (const value of ['máximo 5%', '5 % mínimo', '≤ 5,00 %', 'hasta 5%', '±5%'])
    assert.match(checkBounds([{ ...plan, value }, spec], originals, '')!, /L-11/)
  assert.match(checkBounds([plan, spec], originals, 'Ambos indican un máximo de 5%')!, /L-11/)
  assert.equal(checkBounds([{ ...plan, value: '5%' }], originals, 'El plano rotula 5%.'), undefined)
})
test('La pregunta conserva alternativas y añade referencias de páginas y partidas presentes', () => {
  const question = citeQuestion('¿Qué pendiente corresponde según L-11?', [plan, spec], originals)
  assert.equal(question, '¿Qué pendiente corresponde según L-11 (ET-20, pág. 8 § 2.3.4)?')
  assert.equal(citeQuestion(question, [plan, spec], originals), question)
  assert.doesNotMatch(citeQuestion('¿Qué se define?', [spec], [originals[0]]), /2\.3\.4/)
})
test('La inversión requiere las dos parejas de dimensiones y admite unidades distintas', () => {
  const row = (pageKey: string, modeloVentana: string, ancho: string, altoElemento: string) => ({
    pageKey,
    modeloVentana,
    ancho,
    altoElemento,
    bordesMismoModeloYEtapaDeProyecto: true,
    cadenaVertical: null,
  })
  const pages = new Map(['a', 'b'].map((sheet) => [sheet, { sheet, hints: [] }]))
  const check = (w: string) =>
    checkReadings(
      [
        row('a', 'V7', '1 m', '2 m'),
        row('b', 'V7', w, '110 cm'),
        row('a', 'V8', '1.30 m', '1.1 m'),
        row('b', 'V8', '100 cm', '2 m'),
      ],
      pages,
      'Ventanas V7 y V8',
    )
  assert.equal(check('130 cm').interchanged, true)
  assert.equal(check('120 cm').interchanged, false)
})
test('Resalta textos verticales en ambos sentidos y solo reutiliza la página y zona exactas', async () => {
  const file = await PDFDocument.create()
  const page = file.addPage([500, 600])
  page.drawText('1.25', { x: 100, y: 250, size: 14, rotate: degrees(90) })
  page.drawText('1.75', { x: 200, y: 370, size: 14, rotate: degrees(-90) })
  const bytes = await file.save()
  const area: Rect = [0.1, 0.25, 0.6, 0.5]
  const full = await inspectPdf(bytes, 1)
  const marks = highlights(full.detailRows(area), area, '1,25 m y 1,75 m')
  assert.equal(marks.length, 2)
  for (const [x, y, w, h] of marks) assert.ok(x > 0 && y > 0 && h > w && y + h < 1)
  assert.equal(highlights(full.detailRows(area), area, '1,75 cm').length, 0)
  const request = requestView(1, area, true)[viewHeader]
  assert.equal(cachedRaster(bytes, request), undefined)
  const crop = await inspectPdf(bytes, 1, area)
  assert.deepEqual(cachedRaster(bytes, request), { image: full.image, detail: crop.image, numPages: 1 })
  assert.equal(cachedRaster(bytes, requestView(1, [0.1, 0.25, 0.7, 0.5], true)[viewHeader]), undefined)
  assert.equal(cachedRaster(bytes, requestView(2, area)[viewHeader]), undefined)
  assert.equal(cachedRaster(bytes, '{'), undefined)
  assert.equal(cachedRaster(bytes.slice(0, -1), request), undefined)
})
