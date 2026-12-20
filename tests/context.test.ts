import assert from 'node:assert/strict'
import test from 'node:test'
import { PDFDocument } from 'pdf-lib'
import { contextQuestion, localScope, located, measuredReference, rememberAnswer } from '../server/context'
import { investigate } from '../server/luna'
import { retrieval } from '../server/retrieval'
import { enrich, technicalTerms, answerMatch } from '../server/technical-index'
import { simpleProperty } from '../server/nominal'
import { split, draftConflict } from '../server/topics'

test('Las alternativas deben estar en las fuentes y distinguir elementos completos', () => {
  const pages = ['V10 patio - 90 cm', 'V2 interior - 95 cm']
  const question = contextQuestion(['V1', 'V10 patio', 'V2 interior', 'V2 interior', '<script>'], pages)
  assert.equal(question, '¿Qué parte de la obra está afectada, V10 patio, V2 interior u otra?')
  assert.match(
    contextQuestion(['Ventana V10 patio', 'Ventana V2 interior'], pages)!,
    /V10 patio, V2 interior/,
  )
  assert.equal(contextQuestion(['V1', 'V2'], pages), undefined)
})

test('La consecuencia y la respuesta conservan una sola observación entre especialidades', () => {
  for (const [issue, effect, reply] of [
    ['El diámetro de la red difiere.', 'Dejé la compra pendiente.', 'Es el tramo de la cocina.'],
    ['Las fechas difieren.', 'No puedo coordinar la recepción.', 'Es la entrega de la etapa sur.'],
    ['Los interruptores tienen alturas distintas.', 'Detuve el trazado.', 'Son los del salón.'],
    ['El espesor del camino no coincide.', 'El pedido quedó detenido.', 'Corresponde al acceso.'],
    ['El material de la red de gas cambia.', 'No liberé la compra.', 'Se trata del tramo exterior.'],
  ])
    for (const sep of [' ', '\n']) {
      const text = [issue, effect, reply].join(sep)
      assert.deepEqual(
        split(text).map((t) => t.text),
        [text],
      )
    }
  assert.equal(split('Hay dos diámetros. Además hay una fuga en la cocina.').length, 2)
  assert.equal(split('El ramal de la oficina difiere. Es el de la cocina.').length, 2)
  for (const prefix of ['Dos', 'En el plano IS 3 de 4 dos']) {
    for (const sep of ['. ', ', ', '\n', '; ']) {
      const text =
        prefix +
        ' descargas de WC indican 50 mm' +
        sep +
        'Confirmar si corresponden a lavamanos o WC y revisar su diámetro.'
      assert.deepEqual(
        split(text).map((t) => t.text),
        [text],
      )
      for (const page of ['p.', 'pag.', 'pág.', 'pp.', 'sec.']) {
        const question =
          '¿Qué diámetro corresponde a las descargas de W.C. en la lám. IS-03 según EE.TT. ' + page + ' 14?'
        assert.equal(draftConflict({ text, subject: 'Diámetros de descarga', question }), undefined)
      }
    }
  }
  assert.equal(
    split('La tubería tiene 50 mm. Confirmar su diámetro. Además hay una fuga en la cocina.').length,
    2,
  )
  assert.equal(split('La descarga indica 50 mm. Revisar el enchufe del baño.').length, 2)
  for (const label of [
    '«Desc. WC»',
    '"Conex. AF"',
    '“Alim. AC”',
    'Desc. WC',
    'Desc. de WC',
    '«Vent. sanitaria»',
  ]) {
    const question = '¿Se confirma el artefacto rotulado ' + label + ' y el diámetro de su ramal?'
    assert.deepEqual(
      split(question).map((t) => t.text),
      [question],
    )
    assert.equal(split(question + ' ¿Qué ancho tiene la puerta?').length, 2)
  }
  for (const question of [
    '¿Qué diámetro de P.V.C. corresponde a estas descargas (IS-03, p. 1; EE. TT., sec. 3.2)?',
    '¿Qué diámetro se confirma para ambas descargas (EE.TT., pág. 14; IS-03, pág. 1)?',
    '¿Qué diámetro corresponde al ramal según la lám. 2 (diám. 50 mm; 75 mm según la especificación)?',
  ])
    assert.deepEqual(
      split(question).map((t) => t.text),
      [question],
    )
  assert.equal(split('¿Qué diámetro aplica al colector; qué altura se exige para la reja?').length, 2)
  assert.equal(split('La ventana V3 está fisurada. Confirmar si la ventana V4 está fisurada.').length, 2)
  assert.equal(
    draftConflict({ text: 'Vano V1', subject: 'Ancho', question: '¿Qué ancho tiene la ventana V2?' }),
    'los códigos de los elementos',
  )
  assert.equal(
    draftConflict({
      text: 'Descargas',
      subject: 'Diámetro',
      question: '¿Qué diámetro aplica? ¿Qué pendiente se exige?',
    }),
    'la pregunta',
  )
})

test('Una ambigüedad documental detiene la investigación antes de producir un borrador', async () => {
  process.env.OPENAI_API_KEY = 'test'
  const terms = technicalTerms(
    'Partida 4.3.2 Ventanas V-03 y V4 de aluminio, espesor 11 mm, interruptor 3/32.',
  )
  assert.deepEqual(terms.items, ['4.3.2'])
  assert.ok(terms.elements.includes('v3') && terms.elements.includes('v4'))
  assert.ok(['aluminio', '11mm', '3/32'].every((prop) => terms.properties.includes(prop)))
  assert.equal(simpleProperty('La partida pendiente de revisar tiene otro espesor'), 'espesor')
  const official = enrich({ page: 1, text: 'Preguntas y respuestas. Se rectifica la ventana V3 a 120 cm.' })
  assert.equal(answerMatch(terms, official), true)
  assert.equal(answerMatch(terms, enrich({ page: 1, text: 'Ventana V30, 11 mm.' })), false)
  assert.equal(answerMatch(terms, enrich({ page: 1, text: 'Se rectifica el plazo de entrega.' })), false)
  const doc = {
    id: 'reply',
    current: true,
    type: 'Otro',
    discipline: 'General',
    title: 'Decreto',
    code: 'ACL',
    pages: 1,
    rev: 'A',
  }
  const index = retrieval(
    {
      issue: { ...split('Ventana V3')[0], id: 'i', authorId: 'u' },
      docs: [doc],
      issued: [],
      read: async () => assert.fail('No debe leer PDF para buscar en el índice'),
      loadIndex: async (ids) => {
        assert.deepEqual(ids, ['reply'])
        return new Map([['reply', [official]]])
      },
    },
    new Map([
      ['x', doc],
      ['old', { ...doc, id: 'old', current: false }],
    ]),
    new AbortController().signal,
  )
  const replies = await index.answers('Ventana V3')
  assert.deepEqual(replies.matches, [{ doc, page: 1 }])
  assert.deepEqual(
    (await index.search(['x'], 'Ventana V3', 4, undefined, 'elementos')).map((h) => h.document),
    ['x'],
  )
  assert.deepEqual(await index.indexed('old'), [])
  const pdf = await PDFDocument.create()
  pdf.addPage().drawText('Canal norte y canal sur')
  const bytes = await pdf.save()
  let calls = 0
  const f = await investigate(
    {
      issue: { ...split('El ancho del canal difiere.')[0], id: 'i', authorId: 'u' },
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
    async (_, opts) => {
      calls++
      const body = JSON.parse(String(opts?.body))
      assert.equal(body.store, false)
      assert.equal(body.reasoning.effort, 'high')
      assert.match(body.input, /Canal norte/)
      return Response.json({
        usage: { input_tokens: 20, output_tokens: 10, total_tokens: 30 },
        object: 'response',
        status: 'completed',
        output: [
          {
            type: 'message',
            role: 'assistant',
            content: [
              {
                type: 'output_text',
                text: JSON.stringify({ scope: 'ambiguous', candidates: ['Canal norte', 'canal sur'] }),
              },
            ],
          },
        ],
      })
    },
  )
  assert.equal(calls, 1)
  assert.equal(f.outcome, 'missing')
  assert.match(f.pending, /Canal norte.*canal sur/)
  assert.deepEqual(
    f.usage?.calls.map((c) => c.stage),
    ['context'],
  )
  assert.equal(f.usage?.total, 30)
  assert.equal(f.question, '')
  assert.equal(f.sources.length, 0)
})

test('Separa opciones físicas de valores, recintos y metadatos', () => {
  for (const text of [
    'En el plano IS 3 de 4 dos descargas indican 50 mm.',
    'Lámina EL-12, enchufes a 0,40 m',
    'Plano EST-B3, viga de 25 cm',
  ])
    assert.ok(measuredReference(text))
  for (const text of [
    'La tubería es de 50 mm',
    'Plano IS 3 de 4, revisar las descargas',
    'Plano A1 indica 20 cm',
    'Plano IS 3 de 4, una de las descargas indica 50 mm',
    'Plano A1 o plano A2, muro de 20 cm',
  ])
    assert.ok(!measuredReference(text))
  for (const labels of [
    ['Cimiento G20', 'Cimiento G30'],
    ['Interruptor triple', 'Salón'],
    ['2.4.1 Puerta', 'Puerta'],
    ['Av. Norte', '710-12 Rampa'],
    ['Tubo 45 mm', 'Tubo 50 mm'],
  ]) {
    assert.equal(contextQuestion(labels, labels), undefined)
  }
  const scope = localScope('El pedido de hormigón tiene resistencias distintas.', [
    'Cimiento G20 y sobrecimiento G30',
  ])
  assert.match(scope!, /cimiento, sobrecimiento/)
  assert.doesNotMatch(scope!, /G20|G30/)
  assert.match(localScope('El ancho de las ventanas difiere', ['V1 y V2'])!, /modelo/)
  assert.equal(localScope('Compara todas las ventanas', ['V1 y V2']), undefined)
  for (const text of [
    'Pasamanos de la rampa de acceso',
    'Interruptor doble de la oficina',
    'Placa del alero',
    'Se trata del cimiento corrido',
    'Ventanas V3 y V4',
  ])
    assert.ok(located(text))
})
test('Conserva pregunta y respuesta al ampliar una observación, descarta la memoria si se reemplaza', () => {
  const issue = {
    ...split('Dos anchos para la ventana.')[0],
    id: 'i',
    authorId: 'a',
    finding: {
      outcome: 'missing' as const,
      summary: '',
      question: '',
      pending: '¿Cuál?',
      sources: [],
      actions: [],
    },
  }
  const answer = rememberAnswer(issue, issue.text + ' Es la V2.')
  assert.deepEqual(answer, { question: '¿Cuál?', reply: 'Es la V2.', previous: issue.text })
  assert.equal(rememberAnswer({ ...issue, clarification: answer }, 'Una fuga en la cocina.'), undefined)
})
