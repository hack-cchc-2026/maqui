import assert from 'node:assert/strict'
import test from 'node:test'
import { InvestigationTimer } from '../server/timing'

test('Los tiempos solapados de una misma etapa se cuentan una vez', async () => {
  let ms = 100
  const timer = new InvestigationTimer(() => ms)
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  ms = 105
  const first = timer.measure('Lectura', () => gate)
  ms = 110
  await timer.measure('Lectura', async () => {
    ms = 120
    assert.equal(
      await timer.measure('OCR', async () => {
        ms = 124
        return 8
      }),
      8,
    )
  })
  ms = 135
  release()
  await first
  ms = 140
  await timer.measure('Lectura', async () => {
    ms = 145
  })
  const result = timer.finish()
  assert.deepEqual(result, {
    totalMs: 45,
    stages: [
      { name: 'Lectura', count: 3, durationMs: 35 },
      { name: 'OCR', count: 1, durationMs: 4 },
    ],
  })
})

test('Los errores se propagan sin dejar contenido en los tiempos', async () => {
  let ms = 0
  const timer = new InvestigationTimer(() => ms)
  await assert.rejects(
    timer.measure('Consulta', async () => {
      ms = 100
      throw new Error('dato privado')
    }),
    /dato privado/,
  )
  assert.deepEqual(timer.finish(), {
    totalMs: 100,
    stages: [{ name: 'Consulta', count: 1, durationMs: 100 }],
  })
})

test('El corte del intento acota incluso las operaciones que finalizan tarde', async () => {
  let ms = 0
  const timer = new InvestigationTimer(() => ms)
  const pending = timer.measure('Consulta', async () => {})
  ms = 25
  const result = timer.finish()
  ms = 40
  await pending
  assert.equal(result.stages[0].durationMs, 25)
  assert.deepEqual(timer.finish(), result)
})

test('Clasifica respuestas tardías incluso si llegan desordenadas y recorta al intento', () => {
  let ms = 30
  const timer = new InvestigationTimer(() => ms)
  ms = 80
  timer.interval('Luna', 50, 80)
  timer.interval('Luna', 20, 60)
  timer.interval('Luna', 80, 30)
  timer.interval('Luna', Number.NaN, 30)
  assert.deepEqual(timer.finish(), { totalMs: 50, stages: [{ name: 'Luna', count: 2, durationMs: 50 }] })
})
