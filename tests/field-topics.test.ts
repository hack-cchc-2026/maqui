import assert from 'node:assert/strict'
import test from 'node:test'
import { openingCode, split } from '../server/topics'

test('Una discrepancia conserva todos los códigos y dimensiones sin depender del orden', () => {
  const description = 'Veo cruzados el ancho y el alto de las ventanas V8 y V-07, según el plano de ventanas.'
  const cases = split(description)
  assert.equal(cases.length, 1)
  assert.equal(cases[0].text, description)
  assert.equal(cases[0].element, 'Ventanas V-07 y V-08')
  assert.match(cases[0].subject, /Dimensiones/)
  assert.equal(openingCode(description), openingCode('Revisar V07 y V8 según detalle V-08'))
  assert.notEqual(openingCode(description), openingCode('V07'))
  assert.equal(split('La ventana V7 está fisurada y la ventana V8 no cierra.').length, 2)
  assert.equal(split('En el cuadro de ventanas V11, V12 y V13 hay un desfase.').length, 1)
})

test('Los comentarios ligados a la misma discrepancia mantienen el contexto', () => {
  for (const text of [
    'En la cotización aparece otro perfil. Falta definirlo antes de cortar.',
    'Nos llegaron dos cotizaciones. Hay precios distintos para el mismo interruptor.',
    'El tendido parece corto. Esa misma lámina indica otra longitud.',
  ]) {
    const cases = split(text)
    assert.equal(cases.length, 1)
    assert.equal(cases[0].text, text)
  }
  assert.equal(split('La ménsula quedó suelta. Además el mismo recinto tiene una fuga.').length, 2)
})

test('La ubicación conserva recintos de una misma decisión sin incluir al equipo de oficina técnica', () => {
  assert.equal(
    split('Oficina técnica confirma el interruptor de oficina y baño.')[0].location,
    'Baño y oficina',
  )
})
