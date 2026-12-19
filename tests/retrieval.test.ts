import { matchingScalar, unsupportedDimensions } from '../server/retrieval'
import test from 'node:test'
import assert from 'node:assert/strict'
import { requiresContrast, sameProperty, unresolvedConflict } from '../server/retrieval'
test('Las comparaciones nominales conservan grado, material, orden y unidad', () => {
  assert.ok(sameProperty('G-17', 'G17'))
  assert.ok(sameProperty('50 × 30 × 2 mm', '50x30x2mm'))
  assert.ok(!sameProperty('50×30×2 mm', '30×50×2 mm'))
  assert.ok(!sameProperty('50 mm', '50 cm'))
  assert.ok(!sameProperty('galvanizado', 'inoxidable'))
})
test('El contraste explícito requiere respaldo de ambas fuentes', () => {
  assert.ok(requiresContrast('El cuadro de ventanas difiere de las EETT'))
  assert.ok(requiresContrast('Las especificaciones y el plano'))
  assert.ok(!requiresContrast('¿En qué eje se instala esta ventana?'))
})
test('Una contradicción identificada no queda resuelta por el hecho de detectarla', () => {
  for (const text of [
    'Existe una diferencia documental entre ambos antecedentes.',
    'Los anchos no coinciden.',
    'Las alturas difieren.',
    'Se requiere definir el material.',
  ])
    assert.equal(unresolvedConflict(text, ''), true)
  assert.equal(unresolvedConflict('Se confirma el espesor. No se identifican discrepancias.', ''), false)
  assert.equal(unresolvedConflict('Sin diferencia documental en la partida consultada.', ''), false)
  assert.equal(unresolvedConflict('La lectura es parcial.', '¿En qué eje?'), true)
})
test('El resumen distingue cotas de partidas y rechaza cifras ajenas a las lecturas', () => {
  const notes = ['1.20 × 1.50 m', '1.90 × 1.10 m']
  assert.deepEqual(unsupportedDimensions('Partida 4.7.3 indica 1,2 por 1,5 metros', notes, ''), [])
  assert.deepEqual(unsupportedDimensions('Vano 1.40 × 1.70 m', notes, ''), [1.4, 1.7])
  assert.ok(matchingScalar('OSB de 11 mm', '11mm'))
  assert.ok(!matchingScalar('11mm', '11cm'))
  assert.ok(!unresolvedConflict('No se identificó diferencia documental. No requiere definición.', ''))
})
