import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateGeometry, geometryTool } from '../server/geometry'

function run(operacion: Parameters<typeof calculateGeometry>[0]['operacion'], ...values: string[]) {
  const lecturas = values.map((valor) => ({ pageKey: 'vista', valor }))
  return calculateGeometry({ operacion, lecturas }, (key) => key === 'vista')
}

test('Conserva el dato literal y no confunde micras, milímetros ni pulgadas', () => {
  const r = run('convertir', '0,2 mm', '0.10 micras')
  assert.ok('valores' in r)
  assert.equal(r.lecturas[1].valor, '0.10 micras')
  assert.equal(r.valores[0].micras, 200)
  assert.equal(r.valores[1].mm, 0.0001)
  assert.equal(r.diferenciaAbsolutaMm, 0.1999)
  for (const [a, b] of [
    ['10 µm', '0.01 mm'],
    ['200 μm', '0,2mm'],
    ['¾”', '19,05 mm'],
    ['1 1/2 pulg.', '38,1mm'],
    ['1¼″', '31,75mm'],
    ['0,0001 m', '100 micrómetros'],
  ]) {
    const result = run('convertir', a, b)
    assert.ok('valores' in result)
    assert.equal(result.diferenciaAbsolutaMm, 0)
  }
})

test('Distingue desnivel orientado, porcentaje y discrepancia de nivel', () => {
  const slope = run('pendiente', '0,00 m', '−0.25m', '3m', '8 %')
  assert.ok('cambioNivelMm' in slope)
  assert.equal(slope.cambioNivelMm, -250)
  assert.equal(slope.pendienteCalculadaPorcentaje, 8.333333)
  assert.equal(slope.desnivelSegunPendienteMm, 240)
  assert.equal(slope.desnivelAbsolutoMenosPrevistoMm, 10)
  assert.equal(slope.coincideExactamente, false)
  const exact = run('pendiente', '-10 cm', '15 cm', '2m', '12,5%')
  assert.ok('cambioNivelMm' in exact && exact.coincideExactamente)
})

test('No gira el perfil ni valida la ejecución de excavaciones', () => {
  const p = run('perfil', '50x30x2mm', '3×5×0,2 cm')
  assert.ok('coincidenEnOrden' in p)
  assert.equal(p.coincidenEnOrden, false)
  assert.deepEqual(p.segundaMenosPrimeraMm, [-20, 20, 0])
  const hole = run('cabida', '0.5 x 0.5 x 1.10 m', '150 x 150 x 1000 mm')
  assert.ok('ejesConDeficit' in hole)
  assert.deepEqual(hole.ejesConDeficit, ['ancho', 'largo', 'altura'])
  assert.deepEqual(hole.segundaMenosPrimeraMm, [-350, -350, -100])
  assert.match(hole.aviso, /No autoriza/)
})

test('Rechaza fuentes inexistentes, divisores nulos y unidades sin respaldo', () => {
  assert.equal(
    geometryTool(
      () => {},
      () => {},
      () => false,
    ).name,
    'calcular_geometria',
  )
  assert.ok(
    'corregir' in
      calculateGeometry(
        { operacion: 'convertir', lecturas: [{ valor: '2mm', pageKey: 'inventada' }] },
        () => false,
      ),
  )
  for (const value of [
    '9/32',
    '3/32 mm',
    '1/0”',
    '1.100 mm',
    'km',
    '−3mm',
    '0.00001 micras',
    '2',
    '10%',
    'toString',
  ]) {
    assert.ok('corregir' in run('convertir', value), value)
  }
  assert.ok('corregir' in run('pendiente', '0 m', '10 cm', '0 m', '8%'))
  assert.ok('corregir' in run('perfil', '50x30x2 mm', '5x3 cm'))
  assert.ok('corregir' in run('cabida', '20x30 mm', '20x30 mm'))
})
