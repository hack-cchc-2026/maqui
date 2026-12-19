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
test('SDK Responses con doble local · claves opacas, página visual y rechazo de cita inventada', async () => {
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
    assert.equal(body.model, 'gpt-6-luna')
    const prev = body.input.at(-1).output
    let name = 'listar_documentos'
    let args: object = {}
    if (step === 1) name = 'buscar_rdi'
    if (step === 2) {
      const catalog = JSON.parse(
        body.input.find((i: { type: string }) => i.type === 'function_call_output').output,
      )
      const doc = catalog.find((d: { code: string }) => d.code === 'A-103')
      name = 'abrir_pagina'
      args = { document: doc.key, page: 1, seleccion: false }
    }
    if (step >= 3) {
      if (step === 3) {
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
            page: step === 3 ? 'inventada' : pageKey,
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
  assert.equal(calls.length, 5)
})

test('Fallo de proveedor en doble local · conserva un error seguro en vez de una conclusión simulada', async () => {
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
  const { proposal } = await import('../app/cases')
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
