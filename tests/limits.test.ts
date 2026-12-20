import test from 'node:test'
import assert from 'node:assert/strict'
import { budget, checkBudget, AnalysisLimit, type LimitKind } from '../server/limits'
import { investigate } from '../server/luna'
import { split } from '../server/topics'
import { PDFDocument } from 'pdf-lib'
import type { Investigation } from '../lib/types'
import { NextRequest } from 'next/server'
import { withErrors } from '../server/session'

function isLimit(limit: LimitKind) {
  return (e: unknown) =>
    e instanceof AnalysisLimit && e.limit === limit && !e.message.includes('confidencial')
}
test('Los umbrales se mantienen inclusivos y el cliente recibe un aviso seguro por cada límite', async () => {
  assert.deepEqual(budget, {
    views: 10,
    calls: 22,
    turns: 17,
    characters: 18000000,
    durationMs: 180000,
    operationMs: 18000,
    requestMs: 60000,
    verificationMs: 75000,
    corrections: 2,
    catalog: 120,
    history: 80,
  })
  for (const k of Object.keys(budget) as (keyof typeof budget)[]) {
    checkBudget(k, budget[k])
    assert.throws(() => checkBudget(k, budget[k] + 1), isLimit(k))
    const req = new NextRequest('http://localhost/api/work', { headers: { host: 'localhost' } })
    const res = await withErrors(req, async () => {
      throw new AnalysisLimit(k)
    })
    assert.equal(res.status, 502)
    const body = await res.json()
    assert.equal(body.limit, k)
    assert.match(body.error, /\d/)
  }
})

async function scenario(kind: LimitKind) {
  process.env.OPENAI_API_KEY = 'stub'
  const pdf = await PDFDocument.create()
  pdf.addPage([200, 150]).drawText('Medidas')
  const bytes = await pdf.save()
  let reads = 0,
    step = 0,
    docKey = ''
  const input: Investigation = {
    issue: { ...split('Revisar ancho de la ventana.')[0], id: 'issue', authorId: 'user' },
    docs: Array.from({ length: kind === 'catalog' ? 121 : 1 }, (_, i) => ({
      id: String(i),
      title: 'Plano',
      type: 'Plano',
      discipline: 'Arquitectura',
      code: 'A-' + i,
      rev: '01',
      pages: 1,
      current: true,
    })),
    issued: [],
    read: async () => {
      reads++
      return bytes
    },
  }
  const transport: typeof fetch = async (_url, init) => {
    if (kind === 'provider')
      return Response.json(
        { error: { message: 'confidencial' } },
        { status: 429, headers: { 'x-should-retry': 'false' } },
      )
    const body = JSON.parse(String(init?.body))
    if (step === 1) docKey = JSON.parse(body.input.at(-1).output)[0].key
    const open = step > 0 && (kind === 'views' || kind === 'corrections')
    step++
    return Response.json({
      id: 'resp_' + step,
      object: 'response',
      status: 'completed',
      output: [
        {
          type: 'function_call',
          name: open ? 'abrir_pagina' : 'listar_documentos',
          call_id: 'call_' + step,
          arguments: JSON.stringify(
            open ? { document: docKey, page: kind === 'corrections' ? 2 : 1, seleccion: false } : {},
          ),
          status: 'completed',
        },
      ],
    })
  }
  await assert.rejects(investigate(input, transport), isLimit(kind))
  return { reads, step }
}
test('El SDK admite diez vistas, incluso repetidas, y detiene la undécima antes de leerla', async () => {
  assert.deepEqual(await scenario('views'), { reads: 10, step: 12 })
})
test('El SDK informa el límite de turnos sin atribuirlo a la conexión', async () => {
  assert.equal((await scenario('turns')).step, 17)
})
test('El SDK distingue catálogo, correcciones y cuota HTTP 429 sin exponer detalles', async () => {
  await scenario('catalog')
  await scenario('corrections')
  await scenario('provider')
})
