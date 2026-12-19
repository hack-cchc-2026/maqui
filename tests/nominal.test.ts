import assert from 'node:assert/strict'
import test from 'node:test'
import { compareNominal, matchingScalar } from '../server/nominal'
import { conciseQuestion, retainImpact } from '../server/draft-wording'

const row = (propiedad: string, primera: string, segunda: string) => ({ propiedad, primera, segunda })
const thickness = row('Espesor', 'placa de MDF 18 mm', '1,8 cm')
test('El atributo solicitado se separa del contexto y las dos lecturas se conservan', () => {
  const where = row('Posición', 'Bajo la membrana', 'Sobre los perfiles')
  const scope = compareNominal([thickness, where], 'Me preocupa el espesor del tablero bajo la membrana.')
  assert.equal(scope.allMatch, true)
  assert.equal(compareNominal([row('Material', 'MDF', 'MDF')], 'Necesito definir el espesor').allMatch, false)
  assert.equal(scope.detalle[1].alcance, 'contexto')
  assert.equal(scope.detalle[1].segunda, where.segunda)
  assert.equal(compareNominal([thickness, where], 'Confirmen posición y espesor').allMatch, false)
  assert.equal(
    compareNominal([thickness, { ...where, segunda: 'Sobre la membrana' }], '¿Qué espesor tiene?').allMatch,
    false,
  )
})
test('No transforma códigos en longitudes, no infiere unidades ni ignora grados y límites', () => {
  for (const r of [
    row('Código', '03/12', '3/12'),
    row('Grado', 'G-25', 'G20'),
    row('Diámetro', '35 mm', '35 cm'),
  ]) {
    const c = compareNominal([r], 'Comparar')
    assert.equal(c.conflict, true)
    assert.equal(c.allMatch, false)
  }
  assert.equal(compareNominal([row('Código', '9 / 12', '9/12')], 'Código').allMatch, true)
  assert.equal(compareNominal([row('Espesor', '18', '18')], 'Espesor').incomplete, true)
  assert.equal(compareNominal([row('Material', 'sin datos', 'sin datos')], 'material').incomplete, true)
  assert.equal(compareNominal([row('Material', 'plancha de MDF', 'MDF')], 'material').allMatch, true)
  assert.equal(compareNominal([row('ancho', 'Alto 18 mm', '18 mm')], 'ancho').allMatch, false)
  for (const t of ['mínimo 18 mm', '18 mm ± 1 mm', '18 mm x 3', '18 mm galvanizado', '≤18 mm', '-18 mm'])
    assert.equal(matchingScalar(t, '18 mm'), false)
})
test('La pregunta omite espesores comunes sin borrar datos divergentes ni alterar los originales', () => {
  const data = [row('Diámetro', '32 mm', '40 mm'), row('Espesor', '2 mm', '0,2 cm')]
  const c = compareNominal(data, '¿Qué diámetro se utiliza?')
  const q = '¿Se usa tubo de 32 mm y 2 mm de espesor o de 40 mm con espesor de 2 mm?'
  assert.equal(conciseQuestion(q, c), '¿Se usa tubo de 32 mm o de 40 mm?')
  assert.equal(c.detalle[1].segunda, '0,2 cm')
  const d = compareNominal([data[0], row('Espesor', '2 mm', '3 mm')], 'dimensiones')
  assert.equal(conciseQuestion(q, d), q)
})
test('La consecuencia se conserva como relato sin duplicarla ni suponer detenciones', () => {
  const summary = 'El cuadro difiere de la especificación.'
  const text = 'No coinciden las medidas. Dejé la fabricación en pausa.'
  const value = retainImpact(text, summary)
  assert.match(value, /Se informó que la fabricación quedó en pausa/)
  assert.doesNotMatch(value, /Dejé|«/)
  assert.match(retainImpact('Tengo detenido el pedido.', summary), /el pedido quedó detenido/)
  assert.equal(retainImpact(text, value), value)
  for (const s of [
    'El pedido podría quedar detenido.',
    'El montaje no está detenido.',
    '¿Está la fabricación en pausa?',
    'Las láminas difieren.',
  ])
    assert.equal(retainImpact(s, summary), summary)
})

test('Compara altura escrita en metros abreviados sin confundir una cota con una exigencia mínima', () => {
  const heights = (a: string, b: string) => compareNominal([row('Altura', a, b)], 'Altura del cerramiento')
  assert.equal(heights('1.80 m', '1,95mts').conflict, true)
  assert.equal(heights('1.80 m', '180 cm').allMatch, true)
  assert.equal(heights('1,80 mt.', '1800 mm').allMatch, true)
  assert.equal(heights('1.80 m', 'mínimo 1,80 mts').allMatch, false)
  assert.equal(heights('1.80 m', '1,80 mts por módulo').allMatch, false)
})
