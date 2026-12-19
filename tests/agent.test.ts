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
  const finding = await investigate({ ...data, report: (line) => events.push(line) }, double)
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
