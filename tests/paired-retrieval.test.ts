import test from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { investigate } from '../server/luna'
import { split } from '../server/topics'
import { decisive } from '../server/retrieval'

test('Una sola palabra o dos candidatos cercanos requieren selección de fuentes', () => {
  assert.equal(decisive([]), false)
  assert.equal(decisive([{ score: 15, matches: 1 }]), false)
  assert.equal(
    decisive([
      { score: 11, matches: 4 },
      { score: 10, matches: 3 },
    ]),
    false,
  )
  assert.equal(
    decisive([
      { score: 13, matches: 3 },
      { score: 10, matches: 3 },
    ]),
    true,
  )
})

async function sample(material: string, cover: boolean) {
  const doc = await PDFDocument.create()
  if (cover) doc.addPage().drawText('Portada')
  doc.addPage().drawText('Puerta P7 del taller. Material ' + material)
  return doc.save()
}

test('El par inicial usa páginas físicas y el segundo lector recibe los originales y puede vetar', async () => {
  process.env.OPENAI_API_KEY = 'test'
  const files = await Promise.all([sample('pino', false), sample('roble', true)])
  const docs = ['Plano', 'Especificaciones técnicas'].map((type, i) => ({
    id: String(i),
    code: 'DOC-' + i,
    rev: '02',
    type,
    title: type,
    discipline: 'General',
    current: true,
    pages: i + 1,
  }))
  for (const agree of [true, false]) {
    let step = 0
    const keys: string[] = [],
      images: string[] = []
    const transport: typeof fetch = async (_, init) => {
      const body = JSON.parse(String(init?.body))
      const parts = body.input[0].content
      assert.equal(body.store, false)
      assert.equal(body.reasoning.effort, 'high')
      const call = (name: string, args: object) =>
        Response.json({
          usage: {
            input_tokens: 100,
            output_tokens: 20,
            total_tokens: 120,
            input_tokens_details: { cached_tokens: 30 },
            output_tokens_details: { reasoning_tokens: 7 },
          },
          id: 'resp_' + step,
          object: 'response',
          status: 'completed',
          output: [
            {
              type: 'function_call',
              name,
              call_id: 'call_' + step,
              arguments: JSON.stringify(args),
              status: 'completed',
            },
          ],
        })
      step++
      if (step === 1) {
        for (const item of parts) {
          if (item.type === 'input_image') images.push(item.image_url)
          if (item.type === 'input_text' && item.text.startsWith('{"pageKey"')) {
            const meta = JSON.parse(item.text)
            keys.push(meta.pageKey)
            assert.equal(meta.page, keys.length)
          }
        }
        assert.equal(keys.length, 2)
        assert.ok(images.length >= 2)
        return call('comparar_especificaciones', {
          left: keys[0],
          right: keys[1],
          atributos: [{ propiedad: 'Material', primera: 'pino', segunda: 'roble' }],
        })
      }
      if (step === 2) {
        const { comparison } = JSON.parse(body.input.at(-1).output)
        return call('preparar_borrador', {
          outcome: 'new',
          subject: 'Material de puerta P7',
          summary: 'El plano indica pino y las especificaciones roble.',
          question: '¿Qué material corresponde para P7, pino o roble?',
          pending: '',
          comparison,
          match: null,
          sources: keys.map((page, i) => ({
            page,
            kind: 'used',
            note: 'Lectura de P7',
            value: i ? 'roble' : 'pino',
            criterion: 'Material',
          })),
        })
      }
      assert.equal(body.tools, undefined)
      assert.equal(body.text.format.name, 'revision_documental')
      const originals = parts
        .filter((item: { type: string }) => item.type === 'input_image')
        .map((item: { image_url: string }) => item.image_url)
      assert.deepEqual(originals, images)
      const verdict = {
        details: [{ source: 1, legible: true, obstacle: '' }],
        evidence: 'conflict',
        resolution: 'needs_definition',
        requestRequired: true,
        readings: [
          { source: 1, observed: 'Lectura de prueba de la fuente 1', supported: true, objection: null },
          {
            source: 2,
            observed: 'Lectura de prueba de la fuente 2',
            supported: agree,
            objection: agree
              ? null
              : { claim: 'Medida asignada', problem: 'La cota corresponde al elemento vecino.' },
          },
        ],
        coversScope: true,
        faithful: true,
        candidates: [],
        soundCalculation: true,
        reason: '',
      }
      return Response.json({
        usage: {
          input_tokens: 200,
          output_tokens: 30,
          input_tokens_details: { cached_tokens: 0 },
          output_tokens_details: { reasoning_tokens: 16 },
        },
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
    }
    const result = await investigate(
      {
        issue: {
          ...split('El material de la puerta P7 del taller difiere entre plano y EETT.')[0],
          id: 'x',
          authorId: 'u',
        },
        docs,
        issued: [],
        read: async (id) => files[Number(id)],
      },
      transport,
    )
    assert.equal(step, 3)
    assert.equal(result.usage?.complete, true)
    assert.deepEqual(
      result.usage.calls.map((c) => c.stage),
      ['research', 'research', 'verification'],
    )
    assert.equal(result.usage.input, 400)
    assert.equal(result.usage.output, 70)
    assert.equal(result.usage.cached, 60)
    assert.equal(result.usage.reasoning, 30)
    assert.equal(result.usage.total, 470)
    assert.equal(result.outcome, agree ? 'new' : 'review')
    assert.equal(Boolean(result.verified), agree)
    assert.equal(result.sources.filter((s) => s.kind === 'used').length, agree ? 2 : 0)
  }
})

test('Un código aislado en una retícula no desplaza al detalle del elemento', async () => {
  const { searchPages } = await import('../server/document-index')
  const pages = [
    { page: 1, text: 'P8 '.repeat(30) + '\nVigas de fundación' },
    { page: 2, text: 'Detalle P8' + ' '.repeat(300) + 'Puerta de acceso' },
  ]
  const results = searchPages(pages, 'El ancho de la puerta P-08 no coincide.', 2)
  assert.equal(results[0].page, 2)
  assert.match(results[0].snippet, /P8 Puerta/)
})

test('Las claves del catálogo no atraviesan investigaciones con el mismo texto', async () => {
  const { retrieval } = await import('../server/retrieval')
  const first = await sample('roble', true)
  const second = await sample('pino', false)
  const issue = { ...split('Material puerta P7 del taller')[0], id: 'case', authorId: 'author' }
  for (const prefix of ['antes', 'ahora']) {
    const docs = [first, second].map((_, i) => ({
      id: prefix + i,
      code: prefix + i,
      rev: '01',
      title: 'Puerta',
      type: 'Plano',
      discipline: 'General',
      pages: 2 - i,
      current: true,
    }))
    const keys = docs.map((d) => 'clave' + d.id)
    const lookup = retrieval(
      { issue, issued: [], docs, read: async (id) => (id === docs[0].id ? first : second) },
      new Map(docs.map((d, i) => [keys[i], d])),
      new AbortController().signal,
    )
    const hits = await lookup.search(keys, 'puerta P7 del taller', 4)
    assert.equal(hits.length, 2)
    for (const hit of hits) {
      const index = keys.indexOf(hit.document)
      assert.notEqual(index, -1)
      assert.equal(hit.code, docs[index].code)
      assert.equal(hit.page, 2 - index)
    }
  }
})
