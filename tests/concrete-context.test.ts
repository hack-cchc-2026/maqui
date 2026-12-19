import test from 'node:test'
import assert from 'node:assert/strict'
import { concreteContext, split } from '../server/topics'

const observation =
  'Estamos por hormigonar y la resistencia del plano no coincide con las EETT. Tengo detenido el pedido.'

test('El pedido detenido permanece unido al relato y solo se pregunta por el elemento', () => {
  for (const text of [
    observation,
    'Tengo una discrepancia con el hormigon para el vaciado. Tengo detenido el pedido.',
  ]) {
    assert.deepEqual(
      split(text).map((t) => t.text),
      [text],
    )
    assert.equal(concreteContext(text), '¿Qué elemento de la obra van a hormigonar?')
  }
})

test('Una precisión posterior del elemento conserva el problema y desbloquea la investigación', () => {
  for (const element of [
    'cimiento corrido de la sede',
    'sobrecimiento bajo el muro',
    'radier de la cocina',
    'pavimento del acceso',
  ]) {
    const text = observation + ' Se trata del ' + element + '.'
    assert.deepEqual(
      split(text).map((t) => t.text),
      [text],
    )
    assert.equal(concreteContext(text), undefined)
  }
})

test('No se interrumpe una observación ya identificada ni una duda general sin pedido', () => {
  for (const text of [
    'Vamos a hormigonar las fundaciones y el grado no coincide.',
    observation + ' Aplica el detalle 5 de la lámina B-03.',
    '¿Qué ensayos de resistencia se piden para el hormigón?',
    'Hay que confirmar el grado del acero antes del pedido.',
  ]) {
    assert.equal(concreteContext(text), undefined)
  }
  assert.equal(split(observation + ' El muro está fisurado.').length, 2)
  assert.equal(split(observation + ' Además el enchufe de la oficina quedó suelto.').length, 2)
})
