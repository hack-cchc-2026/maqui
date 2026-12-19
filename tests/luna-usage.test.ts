import test from 'node:test'
import assert from 'node:assert/strict'
import { LunaDiagnostics } from '../server/luna-diagnostics'
import { LunaUsageMeter } from '../server/luna-usage'

test('Cada envío cuenta una sola vez, incluido el reintento, sin alterar la respuesta ni registrar texto', async (t) => {
  t.mock.method(console, 'warn', () => {})
  let first = true
  const payload = {
    output_text: 'dato privado',
    usage: { input_tokens: 90, output_tokens: 10, total_tokens: 100 },
  }
  const diag = new LunaDiagnostics(async () => {
    if (!first) return Response.json(payload)
    first = false
    return Response.json({ error: 'dato privado' }, { status: 503, headers: { 'retry-after': '0' } })
  })
  diag.stage = 'verification'
  const response = await diag.fetch('https://example.invalid/v1/responses', {
    method: 'POST',
    body: '{}',
    signal: new AbortController().signal,
  })
  assert.deepEqual(await response.json(), payload)
  const summary = diag.usage.snapshot()
  assert.ok(summary.calls.every((c) => c.durationMs !== undefined && c.durationMs >= 0))
  assert.equal(summary.total, 100)
  assert.equal(summary.complete, false)
  assert.deepEqual(
    summary.calls.map((c) => [c.stage, c.status]),
    [
      ['verification', 503],
      ['verification', 200],
    ],
  )
  assert.ok(!JSON.stringify(summary).includes('privado'))
})

test('Las respuestas incompletas y los errores de transporte conservan el consumo informado', async () => {
  const meter = new LunaUsageMeter()
  const send = (usage: unknown) =>
    meter.send('research', async () => Response.json({ status: 'incomplete', usage }))
  await send({ input_tokens: 32, output_tokens: 8, output_tokens_details: { reasoning_tokens: 9 } })
  assert.equal(meter.snapshot().total, 40)
  assert.equal(meter.snapshot().reasoning, null)
  await send({ total_tokens: 10 })
  await send({ input_tokens: -1, output_tokens: 3 })
  await assert.rejects(
    meter.send('verification', async () => {
      throw Error('sin respuesta')
    }),
  )
  await meter.send('context', async () => new Response('not JSON'))
  assert.equal(meter.snapshot().total, 50)
  assert.equal(meter.snapshot().calls.length, 5)
  assert.equal(meter.snapshot().complete, false)
  assert.equal(new LunaUsageMeter().snapshot().calls.length, 0)
})
