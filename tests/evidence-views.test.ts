import test from 'node:test'
import assert from 'node:assert/strict'
import { bindViews, type PageView } from '../server/evidence-views'
import { drawingBody, relevance } from '../server/drawing'
import { highlights, spatialIndex } from '../server/regions'
import { matchingScalar } from '../server/retrieval'

test('Distingue el índice de la lámina de un detalle y respeta la consulta de carátula', () => {
  const lines = [
    'Perfil de cubierta',
    'Corte',
    'Viga',
    'Fijación'.padEnd(50) + 'CONTENIDO',
    'Zinc'.padEnd(50) + 'Baranda',
    ' '.repeat(50) + 'REVISOR',
  ]
  const body = drawingBody(lines.join('\n'))
  assert.match(body, /Fijación/)
  assert.doesNotMatch(body, /Baranda/)
  const rows = [
    { x: 0.85, y: 0.69, text: 'Revisor' },
    { x: 0.85, y: 0.75, text: 'Contenido' },
    { x: 0.86, y: 0.8, text: 'Detalle de baranda' },
  ]
  const view = spatialIndex(rows, [], 'Material de baranda')
  assert.equal(view.fit, 'stamp')
  assert.equal(view.focus, undefined)
  assert.ok(view.inStamp([0.84, 0.75, 0.14, 0.18]))
  assert.equal(view.inStamp([0.3, 0.7, 0.15, 0.2]), false)
  assert.ok(spatialIndex(rows, [], 'Baranda en el cajetín').focus)
  assert.equal(relevance('Baranda', 'Caballete de cubierta y fijación de estructura de techumbre'), 'foreign')
  assert.equal(relevance('Baranda', 'Tubo de acero inoxidable'), 'match')
  assert.equal(relevance('Baranda', ''), 'unknown')
})
test('Solo destaca valores legibles completos dentro de la zona confirmada', () => {
  const row = { x: 0.2, y: 0.3, w: 0.07, h: 0.01, text: 'Placa de 18mm' }
  const marks = highlights(
    [row, { ...row, vertical: true }, { ...row, x: 0.48 }, { ...row, text: 'Panel 118mm' }],
    [0.1, 0.2, 0.4, 0.4],
    '18 mm',
  )
  assert.equal(marks.length, 1)
  assert.ok(marks[0][0] > 0.2 && marks[0][0] < 0.25)
  assert.equal(highlights([row], [0, 0, 1, 1], '18 cm').length, 0)
  assert.equal(highlights([{ ...row, text: '2.30' }], [0, 0, 1, 1], '2,3 m').length, 1)
})
test('Asocia página y detalle en ambos sentidos sin confundir zonas, revisiones o descartes', () => {
  const doc = {
    id: 'a',
    code: 'A',
    rev: '1',
    discipline: 'Arquitectura',
    current: true,
    pages: 2,
    type: 'Plano',
    title: 'Cortes',
  }
  const pages = new Map<string, PageView>([
    ['full', { doc, page: 1 }],
    ['detail', { doc, page: 1, rect: [0, 0, 0.1, 0.1] }],
    ['other', { doc, page: 1, rect: [0.5, 0.5, 0.1, 0.1] }],
    ['blocked', { doc, page: 1, blocked: 'ajeno', rect: [0, 0, 0.3, 0.3] }],
    ['next', { doc, page: 2 }],
    ['old', { doc: { ...doc, rev: '0' }, page: 1 }],
  ])
  const used = (page: string) => ({ page, kind: 'used' })
  const sources = [used('full')]
  bindViews(pages, ['detail'], sources)
  assert.equal(sources[0].page, 'detail')
  assert.equal(bindViews(pages, ['full'], [used('detail')])('detail'), 'full')
  for (const ref of ['next', 'old', 'other'])
    assert.equal(bindViews(pages, [ref], [used('detail')])('detail'), 'detail')
  assert.equal(bindViews(pages, ['full'], [used('blocked')])('blocked'), 'blocked')
  assert.equal(bindViews(pages, ['full'], [used('detail'), used('other')])('detail'), 'detail')
  assert.equal(
    bindViews(pages, ['full'], [used('detail'), { page: 'full', kind: 'discarded' }])('detail'),
    'detail',
  )
})
test('Las unidades equivalentes no ocultan otros atributos ni medidas', () => {
  assert.ok(matchingScalar('1,8 cm', '18 mm'))
  assert.ok(!matchingScalar('galvanizado 18 mm', 'inoxidable 1,8 cm'))
  assert.ok(!matchingScalar('2 x 18 mm', '18 mm'))
  assert.ok(!matchingScalar('18 mm y 2 mm', '18 mm'))
})

test('Conserva el título de un detalle cortado por el margen de una llamada técnica', () => {
  const rows = [
    { text: 'Cimiento de hormigón G20', x: 0.3, y: 0.52, h: 0.004, w: 0.06 },
    { text: 'Detalle de fundación', x: 0.2, y: 0.63, h: 0.006, w: 0.05 },
    { text: 'Detalle de otro corte', x: 0.02, y: 0.63, h: 0.006, w: 0.05 },
  ]
  const area = spatialIndex(rows, [], 'Cimiento de hormigón').focus!
  assert.ok(area[0] < 0.2 && area[0] > 0.15)
  assert.ok(area[0] + area[2] >= 0.36)
})
