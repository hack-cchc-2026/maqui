import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import type { Investigation, Rdi, Sample } from '../lib/types'
import { analyze, AnalysisError, split } from '../server/analysis'
import { compare, type Measurement } from '../server/research'
import { samples } from '../server/pdf-samples'
import { draft } from '../server/workflow'

const primary =
  'Baño del departamento 304 en la torre B, piso 3. Los planos de arquitectura y estructuras difieren en el ancho del vano V-01 entre los ejes B y C.'
const compound =
  'Piso 3, torre B, depto. 304. Falta definir el piso del baño. El ducto de ventilación topa con la viga V-12. El ancho del vano V-01 cambia entre arquitectura y estructuras.'
const actor = { id: 'f', name: 'Prueba', role: 'field' as const }
const issue = (text: string) => ({ ...split(text)[0], id: 'topic', authorId: actor.id })
const issued = (text: string, folio: string): Rdi => ({
  ...draft(issue(text), actor),
  state: 'issued',
  folio,
})
const duct = issued(
  'En el baño del 304, piso 3 de la torre B, la viga V-12 interfiere con el ducto de ventilación.',
  'RDI-014',
)
async function investigate(
  text: string,
  records: Rdi[] = [duct],
  docs?: Sample[],
  crop?: Investigation['crop'],
) {
  process.env.RDIF_TEST_FIXTURES = '1'
  process.env.RDIF_AI = 'demo'
  const rows = docs ?? (await samples())
  return analyze({
    issue: issue(text),
    docs: rows.map((row) => row.doc),
    read: async (id) => rows.find((row) => row.doc.id === id)!.bytes,
    issued: records,
    crop,
  })
}

test('Una problemática de dos especialidades conserva texto y ubicación', () => {
  const cases = split(primary)
  assert.equal(cases.length, 1)
  assert.equal(cases[0].text, primary)
  assert.equal(cases[0].disciplines, 'Arquitectura · Estructuras')
  assert.equal(cases[0].location, 'Torre B · Piso 3 · Depto. 304 · Baño · Ejes B y C')
})

test('Localizaciones aisladas en la misma oración y entre frases', () => {
  for (const separator of [' y ', '. ', '; ']) {
    const cases = split(
      'El ducto en el departamento 304 choca con la viga V-12' +
        separator +
        'el vano V-01 en el 502 tiene otro ancho.',
    )
    assert.equal(cases.length, 2)
    assert.equal(cases[0].location, 'Depto. 304')
    assert.equal(cases[1].location, 'Depto. 502')
    assert.doesNotMatch(cases[0].text, /502/)
    assert.doesNotMatch(cases[1].text, /304/)
  }
  assert.equal(split('Ancho del vano en depto. 304 y ancho del vano en depto. 502').length, 2)
  assert.equal(split('¿Cuál es el ancho requerido? ¿Dónde va el enchufe?').length, 2)
  assert.equal(split('Ancho libre entre arquitectura y estructuras').length, 1)
})

test('Una entrada, tres resultados. Las declaraciones son independientes', async () => {
  const cases = split(compound)
  assert.equal(cases.length, 3)
  const outcomes = await Promise.all(cases.map((c) => investigate(c.text)))
  const [finish, duct, opening] = outcomes
  assert.deepEqual(
    outcomes.map((f) => f.outcome),
    ['clear', 'similar', 'new'],
  )
  assert.match(finish.summary, /porcelanato gris/)
  assert.equal(finish.sources[0].page, 2)
  assert.equal(finish.sources[0].rev, '02')
  assert.equal(duct.match?.folio, 'RDI-014')
  assert.match(duct.summary, /no acredita/)
  assert.match(opening.summary, /200 mm/)
  for (const f of outcomes) assert.equal(split(f.question).length, 1)
})

test('Unidades y criterios. Las comparaciones no redondean ni adivinan', () => {
  const m: Measurement = {
    element: 'V-01',
    sector: '304',
    magnitude: 'luz libre',
    direction: 'horizontal',
    faces: 'interiores',
    stage: 'obra gruesa',
    value: '1.200 mm',
  }
  for (const value of ['1,20 m', '120 cm', '1200 mm']) assert.equal(compare(m, { ...m, value }).difference, 0)
  assert.equal(compare(m, { ...m, value: '100,1 cm' }).difference, 199)
  for (const patch of [
    { value: '1.2 m' },
    { value: '1.200 m' },
    { value: '1,200 mm' },
    { value: '500' },
    { value: '12"' },
    { element: 'V-02' },
    { sector: '502' },
    { magnitude: 'marco' },
    { faces: '' },
    { direction: 'vertical' },
    { stage: 'terminaciones' },
  ]) {
    assert.equal(compare(m, { ...m, ...patch }).difference, undefined)
    assert.ok(compare(m, { ...m, ...patch }).reason)
  }
})

test('El marco es otra magnitud, no un tercer valor del vano', async () => {
  const finding = await investigate(
    'Depto. 304. ¿Cómo se compara el ancho del marco con la luz libre del vano V-01?',
  )
  assert.equal(finding.outcome, 'clear')
  assert.match(finding.summary, /magnitudes distintas/)
  assert.doesNotMatch(finding.summary, /\d+ mm/)
  assert.ok(finding.sources.find((s) => s.code === 'D-108' && s.kind === 'used'))
})

test('Descarte explícito y ninguna lectura de la copia borrosa', async () => {
  const docs = await samples()
  const alone = await investigate(
    primary,
    [],
    docs.filter((r) => r.doc.code === 'A-107'),
  )
  assert.equal(alone.outcome, 'missing')
  assert.match(alone.pending, /legible/)
  const finding = await investigate(primary)
  const used = finding.sources.filter((s) => s.kind === 'used')
  assert.deepEqual(
    used.map((s) => [s.code, s.rev, s.value]),
    [
      ['A-103', '04', '1.200 mm'],
      ['E-203', '02', '1.000 mm'],
    ],
  )
  assert.ok(used.every((s) => s.rect))
  for (const f of [alone, finding]) {
    const blurred = f.sources.find((s) => s.code === 'A-107')
    assert.equal(blurred?.kind, 'discarded')
    assert.equal(blurred?.page, 2)
    assert.equal(blurred?.value, undefined)
    assert.match(blurred!.note, /borrosa/)
  }
})

test('La revisión 05 del archivo real reemplaza la 04. Un PDF distinto con el mismo código no respalda medidas', async () => {
  const docs = await samples()
  const arch = docs.find((d) => d.doc.code === 'A-103' && d.doc.current)!
  const selected = {
    ...arch,
    doc: { ...arch.doc, rev: '05', id: 'rev05' },
    bytes: await readFile('fixtures/A-103-05.pdf'),
  }
  arch.doc.current = false
  const revision = await investigate(primary, [], [...docs, selected])
  assert.equal(revision.outcome, 'clear')
  assert.match(revision.summary, /equivalentes/)
  assert.equal(revision.sources.find((s) => s.code === 'A-103')?.rev, '05')
  selected.bytes[15] ^= 1
  const changed = await investigate(primary, [], [...docs, selected])
  assert.equal(changed.outcome, 'missing')
  assert.equal(changed.sources.find((s) => s.code === 'A-103')?.kind, 'discarded')
})

test('Paráfrasis solo entre emitidas de alcance compatible', async () => {
  const rdi = issued(primary, 'RDI-015')
  const text = '¿Se emitió alguna consulta sobre la luz libre de V-01 en el baño del departamento 304?'
  const finding = await investigate(text, [duct, rdi])
  assert.equal(finding.outcome, 'similar')
  assert.equal(finding.match?.folio, 'RDI-015')
  assert.equal((await investigate(text, [duct, { ...rdi, state: 'draft' }])).outcome, 'new')
  for (const changed of [
    'Torre A, vano V-01 del 304',
    'Vano V-02 del departamento 304',
    'Vano V-01 en el departamento 502',
    'Altura de V-01 del baño del 304',
  ]) {
    const other = await investigate(changed, [duct, rdi])
    assert.equal(other.outcome, 'missing')
    assert.equal(other.sources.length, 0)
  }
})

test('Un recorte es aporte humano y jamás prueba por sí solo una lectura', async () => {
  const docs = await samples()
  const docId = docs.find((d) => d.doc.code === 'A-107')!.doc.id
  const f = await investigate(primary + ' Creo que son 850 mm.', [], docs, {
    docId,
    page: 2,
    rect: [0.3, 0.3, 0.45, 0.15],
  })
  assert.ok(f.sources.some((s) => s.docId === docId && s.kind === 'consulted' && s.note.includes('humana')))
  assert.ok(f.sources.every((s) => s.value !== '850 mm'))
  await assert.rejects(
    investigate(primary, [], docs, { docId: 'otro', page: 1, rect: [0, 0, 1, 1] }),
    AnalysisError,
  )
})

test('Un fallo de lectura se propaga como error recuperable sin detalles privados', async () => {
  process.env.RDIF_TEST_FIXTURES = '1'
  process.env.RDIF_AI = 'demo'
  await assert.rejects(
    analyze({
      issue: issue(primary),
      docs: (await samples()).map((r) => r.doc),
      issued: [],
      read: async () => {
        throw new Error('detalle interno')
      },
    }),
    (e) => e instanceof AnalysisError && !e.message.includes('interno') && e.message.includes('reintenta'),
  )
})

test('La descripción y su pregunta de seguimiento conservan un único identificador', () => {
  assert.equal(split('En el hall se instalará la señalética. ¿A qué nivel se ubica?').length, 1)
  assert.equal(split('La ménsula está desalineada. ¿Qué tolerancia aplica?').length, 1)
  assert.equal(split('¿Qué nivel se indicó? ¿Cuál es el color del revestimiento?').length, 2)
  assert.equal(split('El ducto interfiere con la viga. Además, el vano requiere definición.').length, 2)
})

test('Una obra vacía de ejemplos no obtiene lecturas sintéticas ni siquiera con códigos conocidos', async (t) => {
  const previous = process.env.RDIF_TEST_FIXTURES
  t.after(() => {
    if (previous === undefined) delete process.env.RDIF_TEST_FIXTURES
    else process.env.RDIF_TEST_FIXTURES = previous
  })
  delete process.env.RDIF_TEST_FIXTURES
  process.env.RDIF_AI = 'demo'
  const finding = await analyze({
    issue: issue(primary),
    docs: (await samples()).map(({ doc }) => doc),
    read: async () => assert.fail('No debe consultar el catálogo de muestras.'),
    issued: [],
  })
  assert.equal(finding.outcome, 'missing')
  assert.match(finding.summary, /desactivada/)
  assert.deepEqual(finding.sources, [])
})
