import test from 'node:test'
import assert from 'node:assert/strict'
import { clausePairs, checkClauses, internalQuery, supportsClause } from '../server/clauses'
import { contextQuestion } from '../server/context'
import { split } from '../server/topics'

const question =
  '¿Qué espesor se exige para los accesos según 3.1.4, 80 mm del título o mínimo 0,12 m del cuerpo?'
const observation = 'El título de la acera señala 8 cm pero en el texto indica 12 cm de espesor.'
const original =
  '3.1.4 Acera de hormigón, espesor 0,08m\nEn los accesos pesados se usará una losa\nde espesor mínimo de 120 mm.'
const pairs = clausePairs(observation, original)
test('Las dos lecturas de la misma partida requieren fragmentos distintos y unidades compatibles', () => {
  assert.equal(pairs.length, 1)
  assert.ok(supportsClause(pairs, 'Espesor', '80 mm', '0.12 m'))
  assert.ok(!supportsClause(pairs, 'Ancho', '80 mm', '0.12 m'))
  assert.ok(!supportsClause(pairs, 'Espesor', '120 mm', '0.08 m'))
  assert.ok(!supportsClause(pairs, 'Espesor', '8 mm', '12 cm'))
  assert.ok(!supportsClause(pairs, 'Espesor', '8 cm y 5 mm', '12 cm'))
  assert.equal(clausePairs(observation, original.replace('En los', '3.1.5 Otra partida\nEn los')).length, 0)
  assert.equal(clausePairs(observation, original.replace('0,08m', '0,08m ........ 21')).length, 0)
  assert.equal(
    clausePairs(observation, original.replace('mínimo de 120 mm', 'de 120 mm y espesor de 140 mm')).length,
    0,
  )
  assert.equal(internalQuery(observation + ' El plano especifica otra medida.'), false)
})
test('No generaliza un mínimo condicional ni cierra una divergencia en la misma página', () => {
  assert.equal(checkClauses(pairs, question, question, 'new'), undefined)
  assert.match(checkClauses(pairs, question, question, 'clear')!, /difieren/)
  assert.match(checkClauses(pairs, question.replace('mínimo', ''), question, 'new')!, /calificador/)
  assert.match(checkClauses(pairs, question.replace('accesos', 'pavimentos'), question, 'new')!, /aplica/)
  assert.match(checkClauses(pairs, question.replace('0,12', '0,18'), question, 'new')!, /valores/)
  assert.match(checkClauses(pairs, '3.1.40', '3.1.40', 'new')!, /partida/)
})
test('El conjunto explícito sobrevive a cortes del OCR sin suprimir preguntas sobre alternativas', () => {
  const names = ['Ciclovía', 'Vere da']
  assert.equal(contextQuestion(names, names, 'Revisar la vereda y la ciclovía.'), undefined)
  assert.ok(contextQuestion(names, names, 'No sé si corresponde a la vereda o la ciclovía.'))
  assert.ok(contextQuestion(['V1', 'V2'], ['V1 V2'], 'Afecta V10 y V20'))
  assert.ok(contextQuestion(['Canal norte', 'Canal sur'], ['Canal norte y canal sur'], 'Revisar el canal'))
  assert.equal(
    split('En la vereda y la ciclovía, ¿qué espesor hormigonamos?')[0].element,
    'vereda y ciclovía',
  )
})

test('La consulta conjunta conserva los sectores sin trasladar un mínimo a otra partida', async () => {
  const { jointClauseDraft } = await import('../server/clauses')
  const q = 'En los títulos de acera y calzada hay un espesor distinto del cuerpo.'
  const p =
    'En los accesos del recinto (mínimo 1m a cada lado), se requiere una losa de espesor mínimo de 0.09m.'
  const parts = clausePairs(q, '2.4.1 Acera espesor 7 cm\n' + p + '\n2.4.2 Calzada espesor 7 cm\n' + p)
  const draft = jointClauseDraft(parts, q, '2.4.1 y 2.4.2')!
  assert.match(draft.question, /acera.*calzada.*accesos del recinto.*7 cm.*mínimo de 0.09 m/)
  assert.equal(checkClauses(parts, draft.question, draft.summary, 'new'), undefined)
  assert.equal(jointClauseDraft(parts, q, '2.4.1'), undefined)
  assert.equal(
    jointClauseDraft([parts[0], { ...parts[1], body: p + ' Solo al norte.' }], q, '2.4.1 y 2.4.2'),
    undefined,
  )
})
