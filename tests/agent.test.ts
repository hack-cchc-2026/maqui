import { checkVerificationRetry } from './verification-retry'
import test from 'node:test'
import assert from 'node:assert/strict'
import { investigate } from '../server/luna'
import { samples } from '../server/pdf-samples'
import { split, AnalysisError } from '../server/analysis'

async function synthetic() {
  const rows = await samples()
  const issue = { ...split('Comparar el vano V-01 en el 304.')[0], id: 'test', authorId: 'prueba' }
  return {
    issue,
    docs: rows.map((r) => r.doc).filter((d) => d.current),
    issued: [],
    read: async (id: string) => rows.find((r) => r.doc.id === id)!.bytes,
  }
}

// The real SDK sends tool payloads to this in-process double. No transport
// can leave this process. Inspect image parts, never the Authorization header.
test('SDK Responses con doble local · claves opacas, página visual y rechazo de cita inventada', async (t) => {
  const log: string[] = []
  t.mock.method(console, 'warn', (...args: unknown[]) => log.push(String(args[1])))
  process.env.OPENAI_API_KEY = 'test'
  process.env.OPENAI_MODEL = 'gpt-6-luna'
  const data = await synthetic()
  let step = 0
  const calls: string[] = []
  let pageKey = ''
  let image = false
  let corrected = false
  const double: typeof fetch = async (_url, opts) => {
    const body = JSON.parse(opts?.body as string)
    assert.match(body.instructions, /Solicitud de información de obra/)
    assert.match(body.instructions, /Sé breve y directo/)
    assert.match(body.instructions, /Consulta formal/)
    assert.doesNotMatch(JSON.stringify(body), /MARCA_PRIVADA/)
    assert.equal(body.store, false)
    assert.equal(body.reasoning.effort, 'high')
    assert.equal(body.model, 'gpt-6-luna')
    const prev = body.input.at(-1).output
    let name = 'abrir_pagina'
    let args: object = {}
    if (step === 0) {
      const input = body.input[0].content
      const { catalogoInicial: catalog, emisionesIniciales } = JSON.parse(
        typeof input === 'string' ? input : input[0].text,
      )
      assert.deepEqual(emisionesIniciales, [])
      assert.ok(
        !body.tools.some((t: { name: string }) => ['listar_documentos', 'buscar_rdi'].includes(t.name)),
      )
      const doc = catalog.find((d: { code: string }) => d.code === 'A-103')
      name = 'abrir_pagina'
      args = { document: doc.key, page: 1, seleccion: false }
    }
    if (step >= 1) {
      if (step === 1) {
        pageKey = JSON.parse(prev[0].text).pageKey
        image = prev[1].type === 'input_image' && prev[1].image_url.startsWith('data:image/png;base64,')
      } else {
        corrected = Boolean(JSON.parse(prev).corregir)
      }
      name = 'preparar_borrador'
      args = {
        subject: 'Ancho del vano V-01',
        outcome: 'missing',
        summary: 'Falta comprobar una medida.',
        question: '¿Cuál es el ancho del vano?',
        pending: '¿Hay otra lámina?',
        match: null,
        comparison: null,
        sources: [
          {
            page: step === 1 ? 'inventada' : pageKey,
            kind: 'used',
            note: 'Prueba de referencia.',
            value: null,
            criterion: null,
          },
        ],
      }
    }
    step++
    calls.push(name)
    return Response.json({
      usage: { input_tokens: 125, output_tokens: 25, total_tokens: 150 },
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
  }
  const events: string[] = []
  const finding = await investigate(
    {
      ...data,
      issue: {
        ...data.issue,
        template: {
          id: 'test',
          name: 'MARCA_PRIVADA',
          style: 'direct',
          boxes: [
            { field: 'question', rect: [0, 0, 1, 0.1] },
            { field: 'subject', rect: [0, 0.2, 1, 0.1] },
          ],
        },
      },
      report: (line) => events.push(line),
    },
    double,
  )
  assert.equal(finding.subject, 'Ancho del vano V-01')
  assert.deepEqual(events, finding.actions)
  assert.equal(finding.sources[0].code, 'A-103')
  assert.equal(finding.sources[0].rev, '04')
  assert.equal(image, true)
  assert.equal(corrected, true)
  const rejected = log.map((line) => JSON.parse(line)).filter((row) => row.event === 'validation')
  assert.equal(rejected.length, 1)
  assert.equal(rejected[0].kind, 'citation')
  assert.equal(rejected[0].rejection, 1)
  assert.match(rejected[0].ref, /^LUNA-[0-9A-F]{10}$/)
  assert.doesNotMatch(log.join(' '), /inventada|A-103|V-01|MARCA_PRIVADA/)
  assert.ok(!log.join(' ').includes(pageKey))
  assert.equal(finding.usage?.total, 450)
  assert.equal(finding.usage?.complete, true)
  assert.equal(finding.usage?.cached, null)
  assert.equal(finding.usage?.calls.length, 3)
  assert.deepEqual(calls, ['abrir_pagina', 'preparar_borrador', 'preparar_borrador'])
  assert.ok(finding.timing?.stages.some((s) => s.name === 'Luna · propuesta' && s.count === 2))
})

test('Fallo de proveedor en doble local · conserva un error seguro en vez de una conclusión simulada', async () => {
  await checkVerificationRetry()
  process.env.OPENAI_API_KEY = 'test'
  const failure: typeof fetch = async () =>
    Response.json({ error: { message: 'texto interno de prueba' } }, { status: 403 })
  await assert.rejects(
    investigate(await synthetic(), failure),
    (e) => e instanceof AnalysisError && e.message.includes('403') && !e.message.includes('interno'),
  )
})

test('Sin plantilla, la guía pide corregir materia y consulta. El autor conserva su asunto manual', async () => {
  process.env.OPENAI_API_KEY = 'test'
  const data = await synthetic()
  const { proposal } = await import('../lib/proposal')
  const actions = [
    'listar_documentos',
    'buscar_rdi',
    'preparar_borrador',
    'preparar_borrador',
    'preparar_borrador',
  ]
  let turn = 0
  const corrections: string[] = []
  const double: typeof fetch = async (_url, opts) => {
    const body = JSON.parse(opts?.body as string)
    assert.match(body.instructions, /Solicitud de información de obra/)
    assert.doesNotMatch(body.instructions, /Formato de la obra\./)
    if (turn > 2) corrections.push(JSON.parse(body.input.at(-1).output).corregir)
    const name = actions[turn++]
    const args =
      turn < 3
        ? {}
        : {
            subject: turn === 3 ? ' ' : 'Definición del ancho libre del vano V-01',
            summary: 'Se informó una duda sobre el ancho libre. Falta la lámina de detalle.',
            question: turn === 4 ? 'Ejecutar el vano.' : '¿Qué ancho libre corresponde al vano V-01?',
            pending: '¿Puede aportar la lámina del vano V-01?',
            outcome: 'missing',
            match: null,
            comparison: null,
            sources: [],
          }
    return Response.json({
      id: 'resp_' + turn,
      object: 'response',
      status: 'completed',
      output: [
        {
          type: 'function_call',
          name,
          call_id: 'call_' + turn,
          arguments: JSON.stringify(args),
          status: 'completed',
        },
      ],
    })
  }
  const result = await investigate({ ...data, docs: [] }, double)
  assert.equal(corrections.length, 2)
  assert.match(corrections[0], /materia/)
  assert.match(corrections[1], /pregunta/)
  const original = { ...data.issue, background: '', pending: '', question: '', sources: [] }
  assert.equal(proposal(data.issue, original, result).subject, 'Definición del ancho libre del vano V-01')
  assert.equal(proposal(data.issue, { ...original, subject: 'Mi asunto' }, result).subject, 'Mi asunto')
  assert.equal(proposal(data.issue, original, { ...result, subject: undefined }).subject, original.subject)
})

test('Un pedido sin elemento pide el dato antes de enviar documentos o hacer inferencias', async () => {
  let calls = 0
  const f = await investigate(
    {
      issue: {
        ...split('Vamos a hormigonar y la resistencia difiere. Tengo un pedido detenido.')[0],
        id: 'a',
        authorId: 'b',
      },
      docs: [],
      issued: [],
      read: async () => {
        calls++
        return new Uint8Array()
      },
    },
    async () => {
      calls++
      throw Error('No debe solicitarse')
    },
  )
  assert.equal(f.outcome, 'missing')
  assert.match(f.pending, /elemento/)
  assert.equal(calls, 0)
  assert.equal(f.sources.length, 0)
  assert.ok(f.timing)
  assert.equal(f.usage?.total, 0)
  assert.equal(f.usage?.complete, true)
  assert.deepEqual(f.usage?.calls, [])
})

test('Dos solicitudes de la misma vista en el mismo turno comparten lectura y clave', async () => {
  process.env.OPENAI_API_KEY = 'test'
  const data = await synthetic()
  let step = 0,
    checked = false
  const double: typeof fetch = async (_url, options) => {
    const body = JSON.parse(String(options?.body))
    const call = (id: string, name: string, args: object) => ({
      type: 'function_call',
      call_id: id,
      name,
      arguments: JSON.stringify(args),
      status: 'completed',
    })
    let output
    if (step === 0) {
      output = ['a', 'b'].map((id) =>
        call(id, 'abrir_pagina', { document: 'A-103', page: 1, seleccion: false }),
      )
    } else {
      const views = body.input
        .filter((x: { type: string }) => x.type === 'function_call_output')
        .map((x: { output: unknown[] }) => x.output)
      assert.equal(views.length, 2)
      assert.equal(views.flat().filter((part: { type: string }) => part.type === 'input_image').length, 1)
      const keys = views.map((v: { text: string }[]) => JSON.parse(v[0].text).pageKey)
      assert.equal(keys[0], keys[1])
      checked = true
      output = [
        call('c', 'preparar_borrador', {
          outcome: 'missing',
          subject: 'Vano',
          summary: 'Falta precisar el sector.',
          pending: '¿Qué sector?',
          question: '¿Qué sector corresponde?',
          comparison: null,
          match: null,
          sources: [],
        }),
      ]
    }
    return Response.json({ id: 'resp_' + step++, object: 'response', status: 'completed', output })
  }
  const result = await investigate(data, double)
  assert.ok(checked)
  assert.equal(result.sources.length, 1)
  assert.equal(result.timing?.stages.find((s) => s.name === 'Recuperación de PDF')?.count, 1)
})
