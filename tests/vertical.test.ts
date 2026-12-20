import test from 'node:test'
import assert from 'node:assert/strict'
import OpenAI from 'openai'
import type { Finding, Source } from '../lib/types'
import {
  checkVertical,
  confirmedHeight,
  heightGuide,
  requiresHeight,
  sectionFocus,
  heightReferences,
} from '../server/vertical'
import { spatialIndex, type Label } from '../server/regions'
import { accepted, attachDetails, verify, type Original } from '../server/verification'
import { relevance } from '../server/drawing'

const observation = 'El plano y la especificación discrepan en la altura del cerco.'
const section: Label[] = [
  { x: 0.2, y: 0.7, text: 'N.T.N.' },
  { x: 0.22, y: 0.62, text: '1.80', vertical: true, uprightBox: [0.21, 0.6, 0.007, 0.02], h: 0.007, w: 0.02 },
  { x: 0.23, y: 0.75, text: '0.40', vertical: true },
  { x: 0.2, y: 0.58, text: 'Malla galvanizada' },
  { x: 0.27, y: 0.72, text: 'Tubo de acero en fundación' },
]
const plan: Label[] = [
  { x: 0.71, y: 0.15, text: 'Cerco' },
  { x: 0.79, y: 0.12, text: '1.80' },
  { x: 0.69, y: 0.22, text: 'Detalle 7' },
]
const source: Source = {
  docId: 'f',
  code: 'P',
  rev: 'A',
  page: 1,
  kind: 'used',
  note: 'Corte desde terreno natural al borde superior.',
  value: '1,80 m',
}
const original: Original = {
  images: ['hoja', 'detalle'],
  native: '',
  ocr: '',
  labels: section,
  detail: sectionFocus(section, observation),
  drawing: true,
}
const axis = {
  fuente: 1,
  vista: 'corte',
  eje: 'vertical',
  desde: 'terreno',
  hasta: 'borde_superior',
  rotulo: '1.80',
}

test('Prioriza la sección anclada al nivel frente a una modulación en planta de igual cifra', () => {
  const view = spatialIndex([...plan, ...section], [], observation)
  assert.ok(view.focus)
  const rows = view.detailRows(view.focus)
  assert.deepEqual(rows, section)
  assert.deepEqual(heightGuide(observation, rows)?.rotulosVerticalesSobreNivel, [
    { nivel: 'N.T.N.', rotulo: '1.80' },
  ])
  assert.equal(relevance('altura de reja', rows.map((r) => r.text).join(' ')), 'unknown')
  assert.equal(sectionFocus(plan, observation), undefined)
  assert.equal(
    sectionFocus([...section, { x: 0.215, y: 0.603, text: '1.45', vertical: true }], observation),
    undefined,
  )
  assert.equal(sectionFocus(section, 'separación de postes del cerco'), undefined)
  assert.ok(requiresHeight('Altura de baranda'))
  assert.ok(requiresHeight('Alto del muro'))
  assert.ok(!requiresHeight('Altura de ventana de muro'))
})

test('Filtra fuentes horizontales, notas ajenas y cotas del empotramiento antes de revisar', () => {
  const check = (s: Source, prose = '') => checkVertical(observation, [s], [original], prose)
  assert.equal(check(source), undefined)
  const chain = [...plan, { x: 0.65, y: 0.13, text: '1.80' }]
  assert.match(checkVertical(observation, [source], [{ ...original, labels: chain }], '')!, /repetida/)
  assert.match(check({ ...source, note: 'Según largos en planta.' })!, /planta/)
  assert.match(check({ ...source, note: 'Según detalle 7.' })!, /detalle/)
  assert.match(check(source, 'Altura según detalle 7')!, /detalle/)
  assert.match(check({ ...source, value: '0.40 m' })!, /rótulo/)
  assert.equal(
    checkVertical(observation, [source], [{ ...original, drawing: false, detail: undefined }], 'Partida 3.4'),
    undefined,
  )
  assert.ok(checkVertical(observation, [source], [{ ...original, detail: undefined }], ''))
  assert.ok(confirmedHeight(axis, source, original))
  for (const edit of [
    { vista: 'planta' },
    { eje: 'horizontal' },
    { desde: 'piso' },
    { desde: 'fundacion' },
    { hasta: 'parcial' },
    { rotulo: '1,80 cm' },
    { rotulo: '0.40' },
  ])
    assert.ok(!confirmedHeight({ ...axis, ...edit }, source, original))
})

test('La lectura independiente exige confirmar la dirección, ambos extremos y el recorte para validar', async () => {
  const finding: Finding = {
    summary: 'Altura acreditada',
    question: '',
    pending: '',
    actions: [],
    outcome: 'clear',
    sources: [source],
  }
  const review = async (vista: string, recorteCompletoYLegible = true) => {
    const client = new OpenAI({
      apiKey: 'test',
      fetch: async (_url, init) => {
        const body = JSON.parse(String(init?.body))
        assert.ok(body.text.format.schema.required.includes('alturas'))
        assert.doesNotMatch(JSON.stringify(body.input), /rotulosVerticalesSobreNivel/)
        const result = {
          evidence: 'agreement',
          resolution: 'documented',
          requestRequired: false,
          coversScope: true,
          faithful: true,
          candidates: [],
          soundCalculation: true,
          reason: '',
          readings: [
            { source: 1, observed: 'Lectura de prueba de la fuente 1', supported: true, objection: null },
          ],
          alturas: [{ ...axis, vista, recorteCompletoYLegible }],
        }
        return Response.json({
          object: 'response',
          status: 'completed',
          output: [
            {
              type: 'message',
              role: 'assistant',
              content: [{ type: 'output_text', text: JSON.stringify(result) }],
            },
          ],
        })
      },
    })
    return verify(client, 'test', new AbortController().signal, observation, finding, [original], [])
  }
  const ok = await review('corte')
  assert.ok(accepted(finding, ok))
  const [detail] = attachDetails(finding, [original], ok)
  assert.ok(detail.attached)
  assert.equal(detail.marks?.length, 1)
  const partial = await review('corte', false)
  assert.equal(accepted(finding, partial), false)
  assert.equal(attachDetails(finding, [original], partial)[0].attached, undefined)
  const bad = await review('planta')
  assert.equal(accepted(finding, bad), false)
  assert.equal(attachDetails(finding, [original], bad)[0].attached, undefined)
})

test('Mantiene ambas alturas en la consulta antes de la verificación sin duplicarlas ni inventar calificadores', () => {
  const rows = [source, { ...source, code: 'ESP', page: 8, value: '2,15mts' }]
  const q = '¿Qué altura rige?'
  const final = heightReferences(q, rows)
  assert.match(final, /P pág. 1 · 1,80 m.*ESP pág. 8 · 2,15mts/)
  assert.equal(heightReferences(final, rows), final)
  assert.equal(heightReferences(q, [source, { ...source, value: 'mínimo 2 m' }]), q)
})

test('Las abreviaturas técnicas de nivel, unidad y especificación conservan una única consulta', async () => {
  const { split } = await import('../server/topics')
  for (const reference of ['N.T.N.', 'N.P.T.', 'N.F.F.', 'EE.TT.', 'E.E.T.T.']) {
    const query =
      '¿Qué altura rige desde ' +
      reference +
      ' (+0.00) hasta el remate, 1.80 m o 2,15 mts. según la partida 4.2 (pág. 8)?'
    assert.deepEqual(
      split(query).map((r) => r.text),
      [query],
    )
  }
  assert.equal(split('¿Cuál es la altura del cerco? ¿Qué sección tiene el ducto?').length, 2)
})
