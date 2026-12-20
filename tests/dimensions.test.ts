import test from 'node:test'
import assert from 'node:assert/strict'
import {
  checkDimensions,
  checkReadings,
  scheduleDraft,
  hasLength,
  needsDimensions,
  type Dimension,
  type DimensionPage,
} from '../server/dimensions'
import { verticalHints } from '../server/regions'
import { unsupportedDimensions } from '../server/retrieval'

const labels = [
  { text: 'V09', x: 0.5, y: 0.6 },
  { text: 'VENTANA', x: 0.5, y: 0.61 },
  { text: '1,10', x: 0.48, y: 0.4, vertical: true },
  { text: '2.00', x: 0.47, y: 0.46, vertical: true },
  { text: '0,90', x: 0.48, y: 0.53, vertical: true },
]
const hints = verticalHints(labels, ['V9'])
const pages = new Map<string, DimensionPage>([
  ['a', { sheet: 'A', hints }],
  ['b', { sheet: 'B', hints: [] }],
  ['zoom', { sheet: 'A', hints }],
])
const windowHeight: Dimension = {
  pageKey: 'a',
  elemento: 'V9',
  sector: 'Fachada',
  etapa: 'Proyecto',
  eje: 'vertical',
  magnitud: 'elemento',
  referencia: 'bordes_elemento',
  desde: 'Base',
  hasta: 'Cabezal',
  valor: '1100 mm',
  cadena: {
    total: '2 m',
    tramos: [
      { desde: 'Piso', hasta: 'Base', funcion: 'antepecho', valor: '90 cm', acumulada: null },
      { desde: 'Base', hasta: 'Cabezal', funcion: 'elemento', valor: '1,10 m', acumulada: '200 cm' },
    ],
  },
}
const other: Dimension = { ...windowHeight, pageKey: 'b', elemento: 'V-09', valor: '1,50 m', cadena: null }
const height = 'Altura de ventana V9'
const check = (data: Dimension[], text = height) => checkDimensions(data, pages, text)

test('Las posiciones solo asocian rótulos rotados inequívocos y nunca proporcionan la medida', () => {
  assert.deepEqual(hints, [{ code: 'V9', lower: '0,90', upper: '1,10', total: '2.00' }])
  assert.deepEqual(verticalHints([...labels, labels[0]], ['V9']), [])
  assert.deepEqual(
    verticalHints(
      labels.map((r) => ({ ...r, vertical: false })),
      ['V9'],
    ),
    [],
  )
  assert.deepEqual(verticalHints(labels, ['V8']), [])
})
test('Separa antepecho, altura propia y total desde piso incluso cuando la suma cierra', () => {
  const out = check([windowHeight, other])
  assert.equal(out.conflict, true)
  assert.match(out.differences[0], /Diferencia absoluta entre fuentes .*1100 mm − 1,50 m.*= 400 mm/)
  assert.match(out.evidence.get('a')!.notes[0], /antepecho 90 cm \+ elemento 1,10 m/)
  assert.equal(check([windowHeight, { ...other, valor: '110 cm' }]).conflict, false)
  assert.throws(() => check([{ ...windowHeight, valor: '2,00 m' }, other]), /extremos/)
  assert.throws(() => check([{ ...windowHeight, cadena: null }, other]), /cadena/)
  const swap = structuredClone(windowHeight)
  swap.cadena!.tramos[0].valor = '110 cm'
  swap.cadena!.tramos[1].valor = swap.valor = '90 cm'
  assert.throws(() => check([swap]), /rótulos/)
  const total: Dimension = { ...windowHeight, desde: 'Piso', magnitud: 'total_desde_piso', valor: '2 m' }
  assert.throws(() => check([total]), /desde piso/)
  assert.ok(check([total], 'Altura total desde piso V9'))
  assert.ok(check([{ ...total, magnitud: 'antepecho', hasta: 'Base', valor: '900 mm' }], 'Antepecho V9'))
  assert.throws(() => check([windowHeight], 'Altura de fabricación V9'), /fabricación/)
  assert.ok(check([{ ...windowHeight, magnitud: 'fabricacion' }], 'Altura de fabricación V9'))
})
test('Valida cada acumulada, continuidad y suma exacta con unidades mixtas', () => {
  const row: Dimension = {
    ...other,
    elemento: 'Ejes',
    eje: 'horizontal',
    referencia: 'ejes',
    magnitud: 'acumulada',
    desde: 'A',
    hasta: 'C',
    valor: '0,3 m',
    cadena: {
      total: '1 m',
      tramos: [
        { desde: 'A', hasta: 'B', valor: '0,1 m', acumulada: null, funcion: 'otro' },
        { desde: 'B', hasta: 'C', valor: '20 cm', acumulada: '300 mm', funcion: 'otro' },
        { desde: 'C', hasta: 'D', valor: '700 mm', acumulada: null, funcion: 'otro' },
      ],
    },
  }
  const validate = (r: Dimension) => check([r], 'Cadena de cotas')
  assert.ok(validate(row))
  assert.ok(validate({ ...row, magnitud: 'parcial', desde: 'B', valor: '200 mm' }))
  assert.throws(() => validate({ ...row, magnitud: 'parcial' }), /parcial/)
  for (const mutation of [{ acumulada: '301 mm' }, { desde: 'A' }, { hasta: 'A' }, { valor: '20' }]) {
    const bad = structuredClone(row)
    Object.assign(bad.cadena!.tramos[1], mutation)
    assert.throws(() => validate(bad))
  }
  assert.throws(() => validate({ ...row, cadena: { ...row.cadena!, total: '1001 mm' } }), /suman/)
})
test('Exige referencias homólogas, todos los códigos y ejes, y páginas independientes', () => {
  for (const mutation of [
    { referencia: 'exterior' },
    { sector: 'Otro' },
    { etapa: 'Montaje' },
    { desde: 'Cara interior' },
    { elemento: 'V8' },
    { magnitud: 'fabricacion' },
    { pageKey: 'zoom' },
    { pageKey: 'x' },
  ] as Partial<Dimension>[])
    assert.throws(() => check([windowHeight, { ...other, ...mutation }]))
  assert.throws(() => check([windowHeight, other], 'Medidas de V9'), /ancho y alto/)
  assert.throws(() => check([windowHeight, other], 'Altura de V8 y V9'), /V-08/)
  const inside: Dimension = {
    ...other,
    elemento: 'Muro',
    referencia: 'interior',
    eje: 'horizontal',
    desde: 'izquierda',
    hasta: 'derecha',
  }
  assert.throws(
    () => check([inside, { ...inside, pageKey: 'a', referencia: 'exterior' }], 'Ancho del muro'),
    /referencia/,
  )
  assert.throws(() => check([inside], 'Ancho exterior del muro'), /cara/)
  assert.ok(check([inside], 'Ancho interior del muro'))
  assert.throws(() => check([inside], 'Ancho interior y exterior del muro'), /dos referencias/)
  assert.throws(
    () => check([{ ...inside, desde: 'cara exterior' }], 'Ancho interior del muro'),
    /contradicen/,
  )
  const outside: Dimension = {
    ...inside,
    referencia: 'exterior',
    desde: 'exterior izquierda',
    hasta: 'exterior derecha',
    valor: '1,75 m',
  }
  assert.equal(check([inside, outside], 'Ancho interior y exterior del muro').conflict, false)
})
test('El enrutamiento distingue materiales de geometría y protege cifras enteras', () => {
  for (const text of [
    height,
    'Dimensiones de ventanas V9 y V8',
    'Medidas del cuadro de ventanas',
    'Cotas parciales y acumuladas',
    'Altura de fabricación',
    'Ancho interior',
    'Altura total desde piso',
  ])
    assert.ok(needsDimensions(text), text)
  assert.ok(!needsDimensions('Material de ventana V9, fabricación detenida'))
  assert.ok(!needsDimensions('Altura de viga V9'))
  assert.deepEqual(unsupportedDimensions('Marca 2,00 m.', ['1,10 m'], ''), [2])
  assert.deepEqual(unsupportedDimensions('Marca 2 m.', ['2,00 m'], ''), [])
  for (const text of ['2,00 m', '2 m', '1150 mm', '90 × 200']) assert.ok(hasLength(text))
  assert.ok(!hasLength('V9 y V8 según A-01 y partida 4.7.3'))
  assert.throws(() => check([{ ...windowHeight, elemento: 'V9 de 2 m' }]), /identificar/)
})

test('El agente bloquea la vía nominal y la reinserción de una altura total en el borrador', async () => {
  const { investigate } = await import('../server/luna')
  const { split } = await import('../server/topics')
  const { PDFDocument } = await import('pdf-lib')
  process.env.OPENAI_API_KEY = 'test'
  const docs = ['Plano', 'Especificaciones técnicas'].map((type, i) => ({
    type,
    id: String(i),
    title: type,
    code: 'D-' + i,
    rev: 'A',
    current: true,
    pages: i + 1,
    discipline: 'Arquitectura',
  }))
  const files = await Promise.all(
    docs.map(async (_, i) => {
      const pdf = await PDFDocument.create()
      if (i) pdf.addPage().drawText('Portada')
      pdf
        .addPage()
        .drawText(
          'Ventana V9 fachada taller. Altura ' + (i ? '1,50 m' : '1,10 m. Antepecho 90 cm. Total 2 m'),
        )
      return pdf.save()
    }),
  )
  let turn = 0,
    comparison = ''
  const keys: string[] = []
  const transport: typeof fetch = async (_, init) => {
    const body = JSON.parse(String(init?.body))
    const call = (name: string, args: object) =>
      Response.json({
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
    const draft = (summary: string) =>
      call('preparar_borrador', {
        outcome: 'new',
        subject: 'Altura de ventana V9',
        summary,
        question: '¿Qué altura corresponde a la ventana V9?',
        pending: '',
        match: null,
        comparison,
        sources: keys.map((page) => ({
          page,
          kind: 'used',
          note: 'Altura 2,00 m',
          value: '2,00 m',
          criterion: 'Total',
        })),
      })
    turn++
    if (turn === 1) {
      for (const part of body.input[0].content)
        if (part.text?.startsWith('{"pageKey"')) keys.push(JSON.parse(part.text).pageKey)
      assert.equal(keys.length, 2)
      return call('comparar_especificaciones', {
        left: keys[0],
        right: keys[1],
        atributos: [{ propiedad: 'Altura', primera: '2,00 m', segunda: '1,50 m' }],
      })
    }
    if (turn === 2 || turn === 4) {
      comparison = JSON.parse(body.input.at(-1).output).comparison
      assert.ok(comparison)
      return draft('El plano indica 2,00 m.')
    }
    if (turn === 3) {
      assert.match(JSON.parse(body.input.at(-1).output).corregir, /comparar_cotas/)
      return call('comparar_cotas', {
        lecturas: [
          { ...windowHeight, pageKey: keys[0] },
          { ...other, pageKey: keys[1] },
        ],
      })
    }
    if (turn === 5) {
      assert.match(JSON.parse(body.input.at(-1).output).corregir, /Omite las medidas/)
      return draft('Las alturas de V9 difieren entre el plano y las especificaciones.')
    }
    assert.equal(body.text.format.name, 'revision_documental')
    const review = JSON.parse(body.input[0].content.at(-1).text)
    assert.match(review.claims[0].criterion, /antepecho 90 cm/)
    assert.match(review.claims[0].value, /1100 mm/)
    assert.doesNotMatch(JSON.stringify(review.claims), /2,00 m/)
    assert.match(review.calculations[0], /400 mm/)
    const verdict = {
      details: [{ source: 1, legible: true, obstacle: '' }],
      evidence: 'conflict',
      resolution: 'needs_definition',
      requestRequired: true,
      readings: [
        { source: 1, observed: 'Lectura de prueba de la fuente 1', supported: true, objection: null },
        { source: 2, observed: 'Lectura de prueba de la fuente 2', supported: true, objection: null },
      ],
      coversScope: true,
      faithful: true,
      candidates: [],
      soundCalculation: true,
      reason: '',
    }
    return Response.json({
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
        ...split('La altura de ventana V9 de la fachada del taller difiere entre plano y EETT.')[0],
        id: 'test',
        authorId: 'test',
      },
      docs,
      issued: [],
      read: async (id) => files[Number(id)],
    },
    transport,
  )
  assert.equal(turn, 6)
  assert.equal(result.verified, true)
  assert.equal(result.sources[0].attached, true)
  assert.ok(result.sources[0].rect)
  assert.equal(result.sources[1].attached, undefined)
  assert.match(result.summary, /1100 mm/)
  assert.match(result.summary, /1,50 m/)
  assert.doesNotMatch(result.summary, /2,00 m/)
})

test('El cuadro resumido de ventanas sigue exigiendo sus parciales y las mismas referencias', () => {
  const row = {
    pageKey: 'a',
    modeloVentana: 'V9',
    bordesMismoModeloYEtapaDeProyecto: true,
    ancho: '120 cm',
    altoElemento: '1,10 m',
    cadenaVertical: { antepecho: '90 cm', totalDesdePiso: '2 m' },
  }
  const spec = { ...row, pageKey: 'b', altoElemento: '1,20 m', cadenaVertical: null }
  const text = 'Las medidas de la ventana V9 difieren del cuadro.'
  const checked = checkReadings([row, spec], pages, text)
  assert.equal(checked.conflict, true)
  assert.deepEqual(checked.scheduleCodes, ['V-09'])
  const safe = scheduleDraft(checked.scheduleCodes, checked.conflict)
  assert.match(safe.question, /ventana V9/)
  assert.ok(Object.values(safe).every((line) => !hasLength(line)))
  assert.match(checked.evidence.get('a')!.values[0], /120 cm × 1,10 m/)
  for (const invalid of [
    { cadenaVertical: null },
    { altoElemento: '2,00 m' },
    { bordesMismoModeloYEtapaDeProyecto: false },
  ])
    assert.throws(() => checkReadings([{ ...row, ...invalid }, spec], pages, text))
})
