import test from 'node:test'
import assert from 'node:assert/strict'
import OpenAI from 'openai'
import { ToolCallError, ModelBehaviorError } from '@openai/agents'
import { LunaDiagnostics } from '../server/luna-diagnostics'
import { AnalysisLimit } from '../server/limits'
import { AnalysisError } from '../server/research'
import { investigate } from '../server/luna'
import { split } from '../server/topics'

const options = () => ({ method: 'POST', body: '{}', signal: new AbortController().signal })
const url = 'https://example.invalid/v1/responses'
const hidden = 'secreto-del-proveedor'
const statusError = (status: number) =>
  Response.json({ error: { message: hidden } }, { status, headers: { 'retry-after': '0' } })

test('El SDK reintenta una sola vez en toda la investigación sin exponer los datos originales', async (t) => {
  process.env.OPENAI_API_KEY = 'test'
  process.env.OPENAI_BASE_URL = 'https://example.invalid/v1'
  const warnings: string[] = []
  t.mock.method(console, 'warn', (...args: unknown[]) => warnings.push(JSON.stringify(args)))
  const calls: string[] = []
  const issue = { ...split('Consultar una instalación.')[0], id: 'ensayo', authorId: 'prueba' }
  const transport: typeof fetch = async (_url, init) => {
    calls.push(String(init?.body))
    if (calls.length !== 2) return statusError(503)
    return Response.json({
      id: 'resp_1',
      object: 'response',
      status: 'completed',
      output: [
        {
          type: 'function_call',
          name: 'listar_documentos',
          call_id: 'call_1',
          arguments: '{}',
          status: 'completed',
        },
      ],
    })
  }
  await assert.rejects(
    investigate({ issue, docs: [], issued: [], read: async () => new Uint8Array() }, transport),
    (error) => {
      assert.ok(error instanceof AnalysisError)
      assert.match(error.message, /503/)
      const ref = error.message.match(/LUNA-[A-F0-9]{10}/)?.[0]
      assert.ok(ref)
      assert.ok(warnings.length === 2 && warnings.every((x) => x.includes(ref)))
      assert.ok(![...warnings, error.message].join('').includes(hidden))
      assert.ok(!warnings.join('').includes(issue.text))
      return true
    },
  )
  assert.equal(calls.length, 3)
  assert.equal(calls[0], calls[1])
  assert.notEqual(calls[1], calls[2])
})

test('No repite contexto opcional, cuota, permisos, otros destinos ni esperas fuera del presupuesto', async () => {
  for (const [endpoint, status, headers] of [
    [url, 429, {}],
    [url, 403, {}],
    [url, 400, {}],
    [url, 503, { 'retry-after': '5' }],
    [url, 503, { 'x-should-retry': 'false' }],
    [url, 502, { 'retry-after-ms': '5000' }],
    ['https://example.invalid/v1/files', 503, {}],
  ] as [string, number, Record<string, string>][]) {
    let calls = 0
    const diagnostics = new LunaDiagnostics(async () => {
      calls++
      return new Response(null, { status, headers })
    })
    await diagnostics.fetch(url, options())
    assert.equal(calls, 1)
    diagnostics.stage = 'research'
    assert.equal((await diagnostics.fetch(endpoint, options())).status, status)
    assert.equal(calls, 2)
  }
})

test('Recupera una caída temporal de red sin reiniciar la señal y respeta la cancelación durante la espera', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const opt = options()
  let calls = 0
  const retry = new LunaDiagnostics(async (_, opts) => {
    assert.equal(opts?.signal, opt.signal)
    if (!calls++)
      throw new TypeError(hidden, { cause: Object.assign(new Error(hidden), { code: 'ECONNRESET' }) })
    return Response.json({ ok: true })
  })
  retry.stage = 'verification'
  assert.equal((await retry.fetch(url, opt)).status, 200)
  assert.equal(calls, 2)
  const controller = new AbortController()
  const cancelled = new LunaDiagnostics(async () => {
    calls++
    setImmediate(() => controller.abort())
    return new Response(null, { status: 502 })
  })
  cancelled.stage = 'research'
  await assert.rejects(cancelled.fetch(url, { ...opt, signal: controller.signal }), { name: 'AbortError' })
  assert.equal(calls, 3)
})

test('El diagnóstico reconoce causas anidadas del SDK y distingue cuota, formato y fallos locales', (t) => {
  const events: string[] = []
  t.mock.method(console, 'warn', (_label: string, event: string) => events.push(event))
  const d = new LunaDiagnostics(async () => {
    throw new Error('sin red')
  })
  const rate = d.failure(
    new ToolCallError(hidden, new OpenAI.APIError(429, { message: hidden }, hidden, new Headers())),
  )
  assert.ok(rate instanceof AnalysisLimit && rate.limit === 'provider')
  const format = d.failure(new ModelBehaviorError(hidden))
  assert.match(format.message, /formato/)
  const local = d.failure(new Error(hidden))
  assert.match(local.message, /interno/)
  assert.deepEqual(
    events.map((e) => JSON.parse(e).kind),
    ['provider', 'format', 'internal'],
  )
  assert.ok(![...events, rate.message, format.message, local.message].join('').includes(hidden))
})

test('La cuota agotada al valorar el contexto evita otra petición con las mismas credenciales', async (t) => {
  t.mock.method(console, 'warn', () => {})
  process.env.OPENAI_API_KEY = 'test'
  process.env.OPENAI_BASE_URL = 'https://example.invalid/v1'
  const { PDFDocument } = await import('pdf-lib')
  const pdf = await PDFDocument.create()
  pdf.addPage().drawText('Canal norte y canal sur')
  const bytes = await pdf.save()
  let calls = 0
  await assert.rejects(
    investigate(
      {
        issue: { ...split('El ancho del canal difiere.')[0], id: 'ejemplo', authorId: 'equipo' },
        docs: ['Plano', 'Informe'].map((type, i) => ({
          id: String(i),
          code: 'X' + i,
          rev: 'A',
          pages: 1,
          type,
          discipline: 'General',
          current: true,
          title: type,
        })),
        issued: [],
        read: async () => bytes,
      },
      async () => {
        calls++
        return statusError(429)
      },
    ),
    (error) => error instanceof AnalysisLimit && error.limit === 'provider' && /LUNA-/.test(error.message),
  )
  assert.equal(calls, 1)
})
