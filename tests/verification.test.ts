import test from 'node:test'
import assert from 'node:assert/strict'
import OpenAI from 'openai'
import {
  missingAlternatives,
  accepted,
  attachDetails,
  hold,
  omittedScope,
  publicText,
  verify,
  type Verdict,
} from '../server/verification'
import { rankDocuments, relatedCopies } from '../server/catalog'
import type { Finding } from '../lib/types'
const sample: Finding = {
  outcome: 'clear',
  summary: 'Hay una indicación.',
  actions: [],
  question: '¿Cuál corresponde?',
  pending: '',
  sources: [{ code: 'X', rev: '2', docId: 'id', page: 2, note: 'Texto provisional', kind: 'used' }],
}
const verdict: Verdict = {
  evidence: 'agreement',
  resolution: 'documented',
  requestRequired: false,
  coversScope: true,
  faithful: true,
  candidates: [],
  soundCalculation: true,
  readings: [{ source: 1, supported: true }],
  reason: '',
}
test('Una segunda lectura incompleta, contradictoria o con alcance reducido no cierra una ficha', () => {
  assert.ok(accepted(sample, verdict))
  for (const invalid of [
    { evidence: 'ambiguous' as const },
    { evidence: 'conflict' as const },
    { coversScope: false },
    { faithful: false },
    { candidates: ['A', 'B'] },
    { soundCalculation: false },
    { readings: [] },
    { readings: [{ source: 2, supported: true }] },
    { readings: [{ source: 1, supported: false }] },
  ])
    assert.ok(!accepted(sample, { ...verdict, ...invalid }))
  const partial = hold(sample.sources, ['Vista'], 'Comprobar')
  assert.equal(partial.outcome, 'review')
  assert.equal(partial.sources[0].kind, 'consulted')
  assert.equal(partial.sources[0].page, 2)
  assert.equal(partial.question, '')
  assert.ok(!JSON.stringify(partial).includes('Texto provisional'))
})
test('El verificador recibe la evidencia original, sin clave privada de archivo ni estado anterior', async () => {
  const client = new OpenAI({
    apiKey: 'test',
    fetch: async (_url, init) => {
      const body = JSON.parse(String(init?.body))
      assert.equal(body.store, false)
      assert.equal(body.tools, undefined)
      assert.equal(body.text.format.type, 'json_schema')
      assert.match(JSON.stringify(body.input), /Lectura independiente/)
      assert.doesNotMatch(JSON.stringify(body.input), /docId|outcome/)
      return Response.json({
        object: 'response',
        status: 'completed',
        output: [
          {
            type: 'message',
            role: 'assistant',
            content: [{ type: 'output_text', text: JSON.stringify(verdict) }],
          },
        ],
      })
    },
  })
  assert.deepEqual(
    await verify(
      client,
      'test',
      new AbortController().signal,
      'Consulta',
      sample,
      [{ images: [], native: 'Lectura independiente', ocr: '' }],
      [],
    ),
    verdict,
  )
})
test('Alcance, referencias públicas y ranking por especialidad', () => {
  assert.equal(publicText('En lámina A-02 (p3_fedc123456).'), 'En lámina A-02.')
  assert.ok(omittedScope('oficina y baño', '¿Qué tipo se instala en baño?'))
  assert.ok(!omittedScope('oficina y baño', '¿Qué tipo se instala en oficina y baño?'))
  const rows = ['Fundaciones', 'Accesibilidad universal y rampa', 'Escantillón'].map((title, i) => ({
    title,
    code: 'A-0' + (i + 1),
    discipline: 'Arquitectura',
    type: 'Plano',
  }))
  assert.equal(rankDocuments('Baranda de pasamanos', rows)[0].i, 1)
  assert.equal(rankDocuments('Tapacán', rows)[0].i, 2)
  assert.equal(rankDocuments('Lámina A3', rows)[0].i, 2)
})

test('Una copia de detalle se vincula solo al código mencionado', () => {
  const doc = {
    id: '1',
    current: true,
    code: 'AR-3',
    title: 'Copia de detalle V-02',
    rev: '1',
    type: 'Plano',
    discipline: 'Arquitectura',
    pages: 2,
  }
  const docs = new Map([['a', doc]])
  assert.equal(relatedCopies('V2 y V3', docs).length, 1)
  assert.equal(relatedCopies('V12', docs).length, 0)
})

test('Un conflicto legible sin solución conocida permite solicitar definición, no cerrar el caso', () => {
  const v: Verdict = {
    ...verdict,
    evidence: 'conflict',
    resolution: 'needs_definition',
    requestRequired: true,
  }
  const f: Finding = { ...sample, outcome: 'new' }
  assert.ok(accepted(f, v))
  assert.ok(!accepted(sample, v))
  assert.ok(!accepted(f, { ...v, requestRequired: false }))
  assert.ok(!accepted(f, { ...v, resolution: 'needs_context' }))
  assert.ok(!accepted(f, { ...v, evidence: 'ambiguous' }))
  assert.ok(!accepted(f, { ...v, readings: [{ source: 1, supported: false }] }))
})

test('La consulta de dos grados conserva ambas alternativas sin alterar la evidencia', () => {
  const sources = ['G25', 'G-30'].map((value) => ({ ...sample.sources[0], value }))
  assert.ok(missingAlternatives('Pedido de hormigón', '¿Qué grado corresponde?', sources))
  assert.ok(!missingAlternatives('Pedido de hormigón', '¿Corresponde G-25 o G30?', sources))
  assert.ok(!missingAlternatives('Pedido de hormigón', '¿Qué grado corresponde?', sources.slice(0, 1)))
})

test('Solo se adjunta un recorte visto y confirmado para la fuente utilizada', () => {
  const f: Finding = { ...sample, sources: [{ ...sample.sources[0], kind: 'consulted' }, sample.sources[0]] }
  const original = {
    images: ['hoja', 'ampliación'],
    native: '',
    ocr: '',
    detail: [0.2, 0.3, 0.1, 0.4] as [number, number, number, number],
  }
  const confirm = { ...verdict, visibleDetails: [1] }
  assert.deepEqual(attachDetails(f, [original], confirm), [
    f.sources[0],
    { ...f.sources[1], rect: original.detail, attached: true },
  ])
  for (const v of [
    verdict,
    { ...confirm, visibleDetails: [2] },
    { ...confirm, faithful: false },
    { ...confirm, soundCalculation: false },
  ])
    assert.deepEqual(attachDetails(f, [original], v), f.sources)
  assert.deepEqual(attachDetails(f, [{ ...original, detail: undefined }], confirm), f.sources)
})
