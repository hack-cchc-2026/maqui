import { matchingScalar, unsupportedDimensions } from '../server/retrieval'
import test from 'node:test'
import assert from 'node:assert/strict'
import { requiresContrast, sameProperty, unresolvedConflict } from '../server/retrieval'
test('Las comparaciones nominales conservan grado, material, orden y unidad', () => {
  assert.ok(sameProperty('G-17', 'G17'))
  assert.ok(sameProperty('50 × 30 × 2 mm', '50x30x2mm'))
  assert.ok(!sameProperty('50×30×2 mm', '30×50×2 mm'))
  assert.ok(!sameProperty('50 mm', '50 cm'))
  assert.ok(!sameProperty('galvanizado', 'inoxidable'))
})
test('El contraste explícito requiere respaldo de ambas fuentes', () => {
  assert.ok(requiresContrast('El cuadro de ventanas difiere de las EETT'))
  assert.ok(requiresContrast('Las especificaciones y el plano'))
  assert.ok(!requiresContrast('¿En qué eje se instala esta ventana?'))
})
test('Una contradicción identificada no queda resuelta por el hecho de detectarla', () => {
  for (const text of [
    'Existe una diferencia documental entre ambos antecedentes.',
    'Los anchos no coinciden.',
    'Las alturas difieren.',
    'Se requiere definir el material.',
  ])
    assert.equal(unresolvedConflict(text, ''), true)
  assert.equal(unresolvedConflict('Se confirma el espesor. No se identifican discrepancias.', ''), false)
  assert.equal(unresolvedConflict('Sin diferencia documental en la partida consultada.', ''), false)
  assert.equal(unresolvedConflict('La lectura es parcial.', '¿En qué eje?'), true)
})
test('El resumen distingue cotas de partidas y rechaza cifras ajenas a las lecturas', () => {
  const notes = ['1.20 × 1.50 m', '1.90 × 1.10 m']
  assert.deepEqual(unsupportedDimensions('Partida 4.7.3 indica 1,2 por 1,5 metros', notes, ''), [])
  assert.deepEqual(unsupportedDimensions('Vano 1.40 × 1.70 m', notes, ''), [1.4, 1.7])
  assert.ok(matchingScalar('OSB de 11 mm', '11mm'))
  assert.ok(!matchingScalar('11mm', '11cm'))
  assert.ok(!unresolvedConflict('No se identificó diferencia documental. No requiere definición.', ''))
})

test('Refina la búsqueda tras responder y vuelve a autorizar antes de reutilizar resultados', async () => {
  const { retrieval } = await import('../server/retrieval')
  const { PDFDocument } = await import('pdf-lib')
  const { split } = await import('../server/topics')
  const pdf = await PDFDocument.create()
  pdf.addPage().drawText('Ficha de ventana V1')
  pdf.addPage().drawText('Ficha de ventana V2')
  const bytes = await pdf.save()
  const doc = {
    id: '1',
    title: 'Detalles',
    type: 'Plano',
    discipline: 'Arquitectura',
    rev: 'A',
    pages: 2,
    current: true,
    code: 'A1',
  }
  const previous = 'Ventana'
  let reads = 0
  const search = () =>
    retrieval(
      {
        issue: { ...split(previous)[0], id: 'tema', authorId: 'u' },
        docs: [doc],
        issued: [],
        read: async () => (++reads > 2 ? new Uint8Array() : bytes),
      },
      new Map([['key', doc]]),
      new AbortController().signal,
    )
  assert.equal((await search().search(['key'], previous, 2)).length, 2)
  const refine = () => search().search(['key'], 'Ventana V2', 2, { previous, reply: 'V2' })
  assert.equal((await refine())[0].page, 2)
  assert.deepEqual(await refine(), [])
  assert.equal(reads, 3)
})
