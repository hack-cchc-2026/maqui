import test from 'node:test'
import assert from 'node:assert/strict'
import OpenAI from 'openai'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { reviewImage, reviewImages } from '../server/review-image'
import { annotationAnchors, proposals, annotatedImage } from '../server/annotations'
import { framedSource } from '../lib/evidence'
import {
  missingAlternatives,
  accepted,
  reviewIssue,
  attachDetails,
  hold,
  omittedScope,
  publicText,
  verify,
  type Verdict,
} from '../server/verification'
import {
  sheetReference,
  heightValue,
  alignHeight,
  checkVertical,
  confirmedHeight,
  cropContext,
} from '../server/vertical'
import { canUseSchedule } from '../server/dimensions'
import { changedPendingActivity, receiptAgreement } from '../server/draft-wording'
import { reviewEffort } from '../server/review-effort'
import { LunaDiagnostics } from '../server/luna-diagnostics'
import { spatialIndex } from '../server/regions'
import { searchPrecedence } from '../server/precedence'
import { precedenceNote } from '../lib/precedence'
import { evidenceGroups } from '../lib/evidence'
import { literalProperty, simpleProperty, compareNominal, matchingScalar } from '../server/nominal'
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
  readings: [{ source: 1, observed: 'Lectura de prueba de la fuente 1', supported: true, objection: null }],
  reason: '',
}
test('Una segunda lectura incompleta, contradictoria o con alcance reducido no cierra una ficha', () => {
  assert.ok(accepted(sample, verdict))
  const ok = verdict.readings[0]
  const objection = {
    claim: 'Dos ramales de 50 mm',
    problem: 'La segunda indicación corresponde al colector.',
  }
  const blocked = { ...verdict, readings: [{ ...ok, supported: false, objection }] }
  assert.equal(reviewIssue(sample, blocked)?.kind, 'review_support')
  assert.match(reviewIssue(sample, blocked)!.message, /X · pág. 2.*Dos ramales de 50 mm.*colector/)
  const two = { ...sample, sources: [...sample.sources, { ...sample.sources[0], code: 'Y' }] }
  assert.equal(accepted(two, { ...verdict, readings: [ok, ok] }), false)
  assert.ok(accepted(two, { ...verdict, readings: [{ ...ok, source: 2 }, ok] }))
  for (const invalid of [
    { reason: 'Existe una objeción pendiente.' },
    { readings: [{ ...ok, observed: ' ' }] },
    { readings: [{ ...ok, objection }] },
    { readings: [{ ...ok, supported: false }] },
    { evidence: 'ambiguous' as const },
    { evidence: 'conflict' as const },
    { coversScope: false },
    { faithful: false },
    { candidates: ['A', 'B'] },
    { soundCalculation: false },
    { readings: [] },
    {
      readings: [
        { source: 2, observed: 'Lectura de prueba de la fuente 2', supported: true, objection: null },
      ],
    },
    {
      readings: [
        {
          source: 1,
          observed: 'Lectura de prueba de la fuente 1',
          supported: false,
          objection: { claim: 'Medida asignada', problem: 'La cota corresponde al elemento vecino.' },
        },
      ],
    },
  ])
    assert.ok(!accepted(sample, { ...verdict, ...invalid }))
  const partial = hold(sample.sources, ['Vista'], 'Comprobar')
  assert.equal(partial.outcome, 'review')
  assert.equal(partial.sources[0].kind, 'consulted')
  assert.equal(partial.sources[0].page, 2)
  assert.equal(partial.question, '')
  assert.ok(!JSON.stringify(partial).includes('Texto provisional'))
  for (const [reason, label] of [
    ['timeout', /tiempo/],
    ['disagreement', /difieren/],
    ['interrupted', /interrumpió/],
  ] as const) {
    const stopped = hold(sample.sources, [], 'Motivo', reason)
    assert.equal(stopped.outcome, 'review')
    assert.match(stopped.subject!, label)
    assert.equal(stopped.sources[0].kind, 'consulted')
    assert.ok(!stopped.verified)
  }
})
test('El verificador recibe la evidencia original, sin clave privada de archivo ni estado anterior', async () => {
  // El borde de una cota puede ser un solo píxel casi blanco.
  const canvas = createCanvas(900, 900)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, 900, 900)
  const blank = canvas.toDataURL('image/png')
  assert.equal(await reviewImage(blank), blank)
  ctx.fillStyle = '#fefefe'
  ctx.fillRect(120, 135, 1, 1)
  ctx.fillStyle = '#112e43'
  ctx.fillRect(260, 260, 460, 460)
  const full = canvas.toDataURL('image/png')
  const prepare = reviewImages(new AbortController().signal)
  const pending = prepare(full)
  assert.equal(prepare(full), pending)
  const trimmed = await pending
  assert.equal(prepare(full), pending)
  assert.equal(await reviewImages(AbortSignal.abort())(full), full)
  const img = await loadImage(trimmed)
  assert.equal(img.width, 632)
  assert.equal(img.height, 617)
  const copy = createCanvas(img.width, img.height).getContext('2d')
  copy.drawImage(img, 0, 0)
  assert.deepEqual(
    copy.getImageData(0, 0, img.width, img.height).data,
    ctx.getImageData(104, 119, img.width, img.height).data,
  )
  ctx.fillRect(0, 0, 1, 1)
  ctx.fillRect(899, 899, 1, 1)
  const edge = canvas.toDataURL('image/png')
  assert.equal(await reviewImage(edge), edge)
  const page = { images: [full], native: 'Lectura independiente', ocr: 'Lectura óptica' }
  let votes: { source: number; number: number; correct: boolean; obstacle: string }[] = []
  const client = new OpenAI({
    apiKey: 'test',
    fetch: async (_url, init) => {
      const body = JSON.parse(String(init?.body))
      assert.equal(body.store, false)
      assert.equal(body.reasoning.effort, 'high')
      assert.equal(new Headers(init?.headers).get('x-stainless-timeout'), '75')
      assert.equal(body.tools, undefined)
      assert.equal(body.text.format.type, 'json_schema')
      assert.match(JSON.stringify(body.input), /Lectura independiente/)
      assert.doesNotMatch(JSON.stringify(body.input), /docId|outcome/)
      const parts = body.input[0].content
      const claims = JSON.parse(parts.at(-1).text).claims
      const props = body.text.format.schema.properties
      assert.ok(props.readings.items.required.includes('observed'))
      assert.ok(props.readings.items.required.includes('objection'))
      const detail = JSON.parse(parts[0].text).observation
      const images = parts.filter((p: { type: string }) => p.type === 'input_image')
      const shared = claims.length === 2 && claims[1].note === 'Cuerpo'
      const tender = JSON.stringify(parts).includes('respuestaLicitacionDescartada')
      if (tender) {
        assert.match(body.instructions, /coversScope=false/)
        assert.match(JSON.stringify(parts), /rectifica/)
      }
      if (props.annotations) {
        assert.equal(images.length, 3)
        assert.equal(images[1].image_url, full)
        assert.notEqual(images[2].image_url, full)
        assert.match(parts.at(-3).text, /copiaAnotada/)
      } else assert.equal(images.length, shared ? 1 : claims.length + Number(tender))
      assert.equal(images[0].image_url, trimmed)
      assert.equal(images[0].detail, 'high')
      assert.equal(JSON.stringify(parts).includes('mismaPaginaEImagenQue'), shared)
      assert.match(JSON.stringify(body.input), /Lectura óptica/)
      return Response.json({
        object: 'response',
        status: 'completed',
        output: [
          {
            type: 'message',
            role: 'assistant',
            content: [
              {
                type: 'output_text',
                text: JSON.stringify(
                  props.details
                    ? {
                        ...verdict,
                        ...(props.annotations ? { annotations: votes } : {}),
                        details:
                          detail === 'Duplicado'
                            ? [
                                { source: 1, legible: true, obstacle: '' },
                                { source: 1, legible: false, obstacle: 'Corte parcial' },
                              ]
                            : [
                                {
                                  source: 1,
                                  legible: detail === 'Completo',
                                  obstacle: detail === 'Completo' ? '' : 'Falta la flecha.',
                                },
                              ],
                      }
                    : tender
                      ? { ...verdict, coversScope: false }
                      : verdict,
                ),
              },
            ],
          },
        ],
      })
    },
  })
  assert.deepEqual(
    await verify(client, 'test', new AbortController().signal, 'Consulta', sample, [page], []),
    verdict,
  )
  const disputed = await verify(
    client,
    'test',
    new AbortController().signal,
    'Consulta',
    sample,
    [page],
    [],
    prepare,
    'high',
    [{ ...page, native: 'Se rectifica el detalle según la aclaración.' }],
  )
  assert.equal(accepted(sample, disputed), false)
  const detail = { ...page, detail: [0.2, 0.3, 0.3, 0.2] as [number, number, number, number] }
  const anchors = annotationAnchors(
    [0.25, 0.39].flatMap((x) => [
      { x, y: 0.36, text: 'Desc. WC', w: 0.04, h: 0.01 },
      { x, y: 0.375, text: '40 mm', w: 0.03, h: 0.01 },
    ]),
    detail.detail,
    'WC 40 mm',
  ).filter((a) => a.text.includes('WC'))
  assert.equal(anchors.length, 2)
  assert.notDeepEqual(anchors[0].rect, anchors[1].rect)
  const layered = annotationAnchors(
    [
      { x: 0.25, y: 0.36, text: 'Desc. WC', w: 0.04, h: 0.01 },
      { x: 0.25, y: 0.375, text: '40 mm', w: 0.03, h: 0.01 },
      { x: 0.251, y: 0.352, text: 'Desc. Lo', w: 0.036, h: 0.009 },
    ],
    detail.detail,
    'WC 40 mm',
  )
  assert.equal(layered.filter((a) => a.layered).length, 1)
  assert.ok(layered.every((a) => !a.text.includes('WC')))
  assert.ok(layered[0].rect[1] < anchors[0].rect[1])
  assert.equal(
    attachDetails(sample, [{ ...detail, anchors: layered }], { ...verdict, visibleDetails: [1] })[0].marks,
    undefined,
  )
  const args = anchors.map((a) => ({
    tipo: 'discrepancia' as const,
    rotulo: a.id,
    zona: null,
    texto: a.text,
  }))
  assert.equal(proposals(anchors, [args[0], args[0]]), undefined)
  assert.equal(
    proposals(anchors, [{ ...args[0], rotulo: null, zona: { x: 0.97, y: 0, ancho: 0.2, alto: 0.1 } }]),
    undefined,
  )
  const proof = await annotatedImage(full, proposals(anchors, args)!)
  assert.ok(proof)
  const marked = { ...detail, images: [full, full], proof }
  const a = { source: 1, number: 1, correct: true, obstacle: '' },
    b = { ...a, number: 2 }
  for (const candidate of [
    [a, b],
    [a],
    [a, a],
    [a, { ...b, correct: false }],
    [a, { ...b, obstacle: 'Tapa el rótulo' }],
    [a, b, { ...b, source: 2 }],
  ]) {
    votes = candidate
    const review = await verify(
      client,
      'test',
      new AbortController().signal,
      'Completo',
      sample,
      [marked],
      [],
      prepare,
    )
    const [s] = attachDetails(sample, [marked], review)
    assert.ok(s.attached)
    assert.equal(s.marks, undefined)
    assert.deepEqual(s.annotations, candidate.length === 2 && candidate[1] === b ? proof.items : undefined)
    assert.equal(framedSource({ ...s, manualRect: detail.detail }).annotations, undefined)
    assert.equal(attachDetails(sample, [marked], { ...review, faithful: false })[0].attached, undefined)
  }
  for (const observation of ['Completo', 'Parcial', 'Duplicado']) {
    const review = await verify(
      client,
      'test',
      new AbortController().signal,
      observation,
      sample,
      [detail],
      [],
      prepare,
    )
    assert.ok(accepted(sample, review))
    assert.equal(!!attachDetails(sample, [detail], review)[0].attached, observation === 'Completo')
    if (observation === 'Parcial') assert.equal(review.detailWarnings?.[1], 'Falta la flecha.')
  }
  for (const samePage of [true, false]) {
    const second = {
      ...sample.sources[0],
      note: samePage ? 'Cuerpo' : 'Revisión distinta',
      rev: samePage ? '2' : '3',
    }
    const pair = { ...sample, sources: [sample.sources[0], second] }
    const partial = await verify(
      client,
      'test',
      new AbortController().signal,
      'Consulta',
      pair,
      [page, page],
      [],
    )
    // Una imagen compartida no permite aceptar dos citas con un solo voto.
    assert.equal(accepted(pair, partial), false)
  }
  assert.equal(page.images[0], full)
})
test('Alcance, referencias públicas y ranking por especialidad y prelación', async () => {
  const rowsByFixture = [
    [0.38, 0.42, 50],
    [0.58, 0.32, 50],
    [0.41, 0.51, 100],
  ].flatMap(([x, y, n]) => [
    { text: 'Desc. WC', x, y, w: 0.03 },
    { text: n + ' mm', x, y: y + 0.012 },
  ])
  const group = spatialIndex(rowsByFixture, [], 'Confirmar diámetro de dos descargas de WC')
  assert.ok(group.focus)
  assert.deepEqual(group.detailRows(group.focus), rowsByFixture)
  assert.equal(spatialIndex(rowsByFixture, [], 'Consultar el largo del pasamanos').focus, undefined)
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
  const doc = {
    ...rows[0],
    id: 'e',
    rev: 'A',
    code: 'EETT',
    type: 'Especificaciones técnicas',
    current: true,
    pages: 4,
  }
  const docs = new Map([
    ['e', doc],
    ['c', { ...doc, id: 'c', type: 'Contrato', pages: 1, code: 'CT' }],
    ['a', { ...doc, id: 'a', code: 'BAG', type: 'Bases administrativas generales', pages: 1 }],
    ['b', { ...doc, id: 'b', code: 'BAE', type: 'Bases administrativas especiales', pages: 1 }],
    ['old', { ...doc, current: false }],
  ])
  const lookup = async (key: string) => {
    if (key === 'e')
      return [
        {
          page: 1,
          text: 'El orden de prelación de documentos será el siguiente:\n• Consultas y aclaraciones.',
        },
        { page: 2, text: '• Los planos de detalle.\n• Las especificaciones técnicas.' },
        {
          page: 3,
          text: '5.2 Proyecto Agua Potable\nLos planos prevalecen sobre las especificaciones técnicas.',
        },
        { page: 4, text: 'Los planos prevalecen sobre las especificaciones.', ocr: true },
      ]
    if (key === 'a')
      return [
        {
          page: 1,
          text: 'El orden de prelación de los oferentes depende de la evaluación de los antecedentes.',
        },
      ]
    if (key === 'b')
      return [{ page: 1, text: 'En caso de discrepancia entre documentos, prevalece el contrato.' }]
    assert.equal(key, 'c')
    return [
      { page: 1, text: 'Los planos priman sobre las especificaciones. Salvo indicación en el contrato.' },
    ]
  }
  const signal = new AbortController().signal
  const result = await searchPrecedence(docs, lookup, 'Circuito eléctrico', signal)
  assert.ok(result.partial)
  assert.deepEqual(
    result.sources.map((s) => s.code + s.page),
    ['EETT1', 'EETT2', 'CT1', 'BAE1'],
  )
  assert.match(result.sources[2].note, /Salvo/)
  assert.equal(evidenceGroups(result.sources).used.length, 0)
  assert.match(precedenceNote([...sample.sources, ...result.sources])!.guidance, /interna/)
  assert.ok(
    (await searchPrecedence(docs, lookup, 'Cañería de agua potable', signal)).sources.some(
      (s) => s.page === 3,
    ),
  )
  assert.equal(precedenceNote(sample.sources), undefined)
  const order = precedenceNote([...sample.sources, { ...sample.sources[0], docId: 'y' }, ...result.sources])
  assert.match(order!.guidance, /consultas y aclaraciones, planos de detalle y EETT/)
  assert.match(order!.references, /EETT Rev. A págs. 1, 2/)
  assert.equal((await searchPrecedence(docs, async () => [], 'Vano', signal)).sources.length, 0)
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
  const input = 'En recepción llegó un tablero de 15 mm y quedó la partida pendiente de revisión.'
  const comparison = compareNominal([{ propiedad: 'espesor', primera: '15 mm', segunda: '15 mm' }], input)
  assert.match(receiptAgreement(input, comparison, ['15 mm', '15 mm'])!, /no acredita la conformidad/)
  assert.equal(receiptAgreement(input.replace('15 mm', '18 mm'), comparison, ['15 mm', '15 mm']), undefined)
  assert.equal(receiptAgreement(input, comparison, ['15 mm', '16 mm']), undefined)
  const hint = { code: 'V7', upper: '1.1', lower: '0.9', total: '2.0' }
  assert.equal(canUseSchedule('Cuadro de ventanas V7', [hint]), true)
  assert.equal(canUseSchedule('Cuadro de ventanas V7 y V8', [hint]), false)
  assert.equal(canUseSchedule('Cuadro de ventanas V7 y su antepecho', [hint]), false)
  assert.equal(canUseSchedule('Cuadro de ventanas V7', [hint, hint]), false)
  const text = 'La partida quedó pendiente de inspección.'
  assert.ok(changedPendingActivity(text, 'El pedido quedó pendiente.'))
  assert.ok(!changedPendingActivity(text, 'La partida sigue pendiente de inspección.'))
  assert.ok(!changedPendingActivity(text + ' El pedido está detenido.', 'El pedido está detenido.'))
  assert.ok(!accepted(f, { ...v, resolution: 'needs_context' }))
  assert.ok(!accepted(f, { ...v, evidence: 'ambiguous' }))
  assert.ok(
    !accepted(f, {
      ...v,
      readings: [
        {
          source: 1,
          observed: 'Lectura de prueba de la fuente 1',
          supported: false,
          objection: { claim: 'Medida asignada', problem: 'La cota corresponde al elemento vecino.' },
        },
      ],
    }),
  )
})

test('La comparación nominal adapta el esfuerzo sin alterar fuentes ni omitir alternativas', async () => {
  assert.equal(simpleProperty('Comparar códigos de interruptores'), 'codigo')
  assert.equal(simpleProperty('Otro espesor de la cubierta'), 'espesor')
  assert.equal(simpleProperty('Comparar espesor y material'), undefined)
  assert.equal(
    simpleProperty(
      'En el plano AS 2 de 2 dos descargas de WC salen acotadas como diámetro 40 mm. Confirmar si corresponden a lavamanos o WC y revisar el diámetro de PVC.',
    ),
    'diametro',
  )
  assert.equal(simpleProperty('Diámetro exterior del tubo'), undefined)
  assert.equal(simpleProperty('Diámetro mínimo del tubo'), undefined)
  assert.equal(literalProperty('diametro', 'Ø 40 mm'), '40 mm')
  for (const v of ['40', '110 mm o 40 mm', 'mínimo 40 mm', 'DN 40', '0 mm', '40 ± 2 mm'])
    assert.equal(literalProperty('diametro', v), undefined)
  assert.equal(literalProperty('codigo', '3/32'), '3/32')
  assert.equal(literalProperty('espesor', '9,5 mm'), '9,5 mm')
  assert.equal(literalProperty('espesor', 'mínimo 9 mm'), undefined)

  const sources = ['G25', 'G-30'].map((value) => ({ ...sample.sources[0], value }))
  assert.ok(missingAlternatives('Pedido de hormigón', '¿Qué grado corresponde?', sources))
  assert.ok(!missingAlternatives('Pedido de hormigón', '¿Corresponde G-25 o G30?', sources))
  assert.ok(!missingAlternatives('Pedido de hormigón', '¿Qué grado corresponde?', sources.slice(0, 1)))
  const readings = sources.map((source, i) => {
    const id = 'D-' + i
    return {
      doc: {
        id,
        code: id,
        rev: '2',
        title: 'Datos',
        type: 'Especificaciones técnicas',
        discipline: 'General',
        current: true,
        pages: 2,
      },
      source: { ...source, docId: id, code: id },
      original: { images: ['pagina'], ocr: '', native: 'Grado ' + source.value },
    }
  })
  const grade = { propiedad: 'Grado', primera: 'G25', segunda: 'G-30' }
  const spec = compareNominal([grade], 'Grado del hormigón')
  assert.equal(reviewEffort(spec, readings, 'Grado', ''), 'medium')
  for (const scope of [
    'Según la OGUC',
    'Verificar norma NCh170',
    'Hay una tolerancia',
    'cota parcial',
    'cotas parciales',
    'cara interior',
    'desnivel',
    'mínimo',
    'dato ilegible',
    'Lectura ±0,5 mm',
  ]) {
    assert.equal(reviewEffort(spec, readings, scope, ''), 'high', scope)
  }
  assert.equal(reviewEffort(spec, [readings[0], readings[0]], 'Grado', ''), 'high')
  assert.equal(reviewEffort(compareNominal([grade, grade], ''), readings, 'Grado', ''), 'high')
  assert.equal(reviewEffort(spec, readings.slice(1), 'Grado', ''), 'high')
  for (const native of ['G250', 'máximo G25', '']) {
    assert.equal(
      reviewEffort(
        spec,
        [{ ...readings[0], original: { images: ['pagina'], native, ocr: 'G25' } }, readings[1]],
        'Grado',
        '',
      ),
      'high',
    )
  }
  for (const [propiedad, primera, segunda] of [
    ['Código', '2/15', '9/15'],
    ['Material', 'Acero', 'Aluminio'],
    ['Espesor', '10 mm', '10 mm'],
  ]) {
    const values = [primera, segunda]
    const pair = readings.map((r, i) => ({
      ...r,
      source: { ...r.source, value: values[i] },
      original: { ...r.original, native: values[i] },
    }))
    assert.equal(
      reviewEffort(compareNominal([{ propiedad, primera, segunda }], propiedad), pair, propiedad, ''),
      'medium',
    )
  }
  const diagnostic = new LunaDiagnostics(async (_url, opts) => {
    const body = JSON.parse(String(opts?.body))
    assert.equal(body.reasoning.effort, 'medium')
    assert.equal(body.store, false)
    assert.equal(body.tools, undefined)
    return Response.json({
      status: 'completed',
      object: 'response',
      output: [
        {
          type: 'message',
          role: 'assistant',
          content: [
            {
              type: 'output_text',
              text: JSON.stringify({
                ...verdict,
                readings: [
                  {
                    source: 1,
                    observed: 'Lectura de prueba de la fuente 1',
                    supported: true,
                    objection: null,
                  },
                  {
                    source: 2,
                    observed: 'Lectura de prueba de la fuente 2',
                    supported: false,
                    objection: {
                      claim: 'Medida asignada',
                      problem: 'La cota corresponde al elemento vecino.',
                    },
                  },
                ],
              }),
            },
          ],
        },
      ],
    })
  })
  await diagnostic.usage.send('research', async () => Response.json({}))
  diagnostic.stage = 'verification'
  diagnostic.verificationEffort = reviewEffort(spec, readings, 'Grado', '')
  const client = new OpenAI({ apiKey: 'test', fetch: diagnostic.fetch })
  const finding = { ...sample, sources: readings.map((r) => r.source) }
  const result = await verify(
    client,
    'test',
    new AbortController().signal,
    'Grado',
    finding,
    readings.map((r) => r.original),
    [],
    undefined,
    diagnostic.verificationEffort,
  )
  assert.equal(accepted(finding, result), false)
  const usage = diagnostic.usage.snapshot()
  assert.deepEqual(
    usage.calls.map((c) => c.effort),
    ['high', 'medium'],
  )
  assert.equal(usage.effort, 'mixed')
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

  // Una ampliación puede excluir el nivel o el elemento aun cuando muestre
  // la misma cifra. Solo la segunda lectura puede autorizar el recorte final.
  const query = 'Altura de la reja'
  assert.equal(sheetReference('El detalle B2 señala', 'EST-B2', []), 'El detalle de la lámina EST-B2 señala')
  assert.equal(sheetReference('El detalle B2 del plano EST-B2', 'EST-B2', []), 'El detalle del plano EST-B2')
  assert.equal(sheetReference('Detalle B2', 'EST-B2', [{ text: 'Detalle B2', x: 0, y: 0 }]), 'Detalle B2')
  assert.equal(sheetReference('Detalle B21', 'EST-B2', []), 'Detalle B21')
  const level = { text: 'N.T.N.', x: 0.26, y: 0.64 }
  assert.equal(heightValue('2,50 metros'), '2,50 m')
  assert.equal(heightValue('200 (cm)'), '200 cm')
  for (const raw of [null, '2.00', '0 m', '-2 m', 'mínimo 2 m', '2 m o 2,50 m', '2 m²']) {
    assert.equal(heightValue(raw), undefined)
  }
  const dimension = { text: '2.00', vertical: true, x: 0.27, y: 0.55 }
  const material = { text: 'Malla galvanizada', x: 0.235, y: 0.56 }
  const section = { ...original, drawing: true, labels: [level, dimension, material] }
  assert.equal(cropContext(query, section, [dimension])?.partial, true)
  assert.equal(cropContext(query, section, [level])?.partial, false)
  assert.equal(cropContext(query, section, [{ ...dimension, x: 0.81 }]), undefined)
  assert.equal(cropContext(query, section, section.labels), undefined)
  const axis = { vista: 'corte', eje: 'vertical', desde: 'terreno', hasta: 'borde_superior', rotulo: '2,00' }
  const height = { ...f.sources[1], note: 'Corte desde el terreno natural al borde superior.' }
  const contrast = compareNominal([{ propiedad: 'Altura', primera: '2 m', segunda: '2,5 m' }], query)
  const doc = {
    id: 'id',
    code: 'X',
    rev: '2',
    type: 'Plano',
    pages: 2,
    current: true,
    title: 'Detalle',
    discipline: 'General',
  }
  const plan = { source: { ...height, value: '2 m' }, doc, original: section }
  const written = {
    source: { ...height, docId: 'y', code: 'Y', value: '2,5 m' },
    doc: { ...doc, code: 'Y', id: 'y', type: 'Especificaciones técnicas' },
    original: { images: ['pagina'], ocr: '', native: 'Altura 2,50mts' },
  }
  assert.equal(reviewEffort(contrast, [plan, written], query, ''), 'medium')
  assert.equal(
    reviewEffort(contrast, [{ ...plan, original: { ...section, labels: [material] } }, written], query, ''),
    'high',
  )
  assert.equal(
    reviewEffort(contrast, [{ ...plan, original: { ...section, detail: undefined } }, written], query, ''),
    'high',
  )
  for (const value of ['2,00 metros', '2 (m)', '200 cm', '2000 milímetros', '2.00']) {
    const source = { ...height, value }
    assert.equal(alignHeight(source, '2 m', section), undefined)
    assert.equal(checkVertical(query, [source], [section], ''), undefined, value)
    assert.ok(confirmedHeight(axis, source, section), value)
    assert.equal(confirmedHeight({ ...axis, vista: 'planta' }, source, section), false)
    assert.equal(confirmedHeight({ ...axis, desde: 'fundacion' }, source, section), false)
    assert.equal(confirmedHeight({ ...axis, rotulo: '2.00 cm' }, source, section), false)
  }
  assert.ok(matchingScalar('2.00 (m)', '200 centímetros'))
  assert.ok(!matchingScalar('2 m mínimo', '200 cm'))
  assert.ok(!matchingScalar('2.000 m', '200 cm'))
  assert.ok(checkVertical(query, [{ ...height, value: '2.00' }], [section], ''))
  assert.ok(checkVertical(query, [{ ...height, value: '2.50 m' }], [section], '')?.includes('2.00'))
  assert.ok(alignHeight({ ...height, value: '2.50 m' }, '2 m', section))
  assert.ok(alignHeight({ ...height, value: '2 cm' }, '2 m', section))
})
