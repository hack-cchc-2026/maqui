import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classifyPdf, disciplines, documentTypes, revisionCells } from '../lib/catalog'

test('Reconoce planos vectoriales sin capa de texto de la obra de ejemplo', () => {
  const doc = classifyPdf('A-103-05.pdf', '')
  assert.equal(doc.type, 'Plano')
  assert.equal(doc.discipline, 'Arquitectura')
  assert.equal(doc.code, 'A-103')
  assert.equal(doc.rev, '05')
  assert.match(doc.reason, /A-103/)
})

test('La portada y el nombre prevalecen sobre citas de normas y planos', () => {
  const doc = classifyPdf(
    'EETT_Terminaciones_REV.B.PDF',
    'Según NCh 170 y plano E-203',
    'Especificaciones técnicas de terminaciones',
  )
  assert.equal(doc.code, 'EETT')
  assert.equal(doc.rev, 'B')
  assert.equal(doc.title, 'Especificaciones técnicas de terminaciones')
  assert.equal(doc.type, 'Especificaciones técnicas')
  assert.equal(doc.discipline, 'Terminaciones')
})

test('Lee el rótulo del PDF y descarta un título automático', () => {
  const doc = classifyPdf('scan-042.pdf', 'CÓDIGO: E-203   REVISIÓN: 02\n PLANTA DE FUNDACIONES', 'Untitled')
  assert.equal(doc.code, 'E-203')
  assert.equal(doc.rev, '02')
  assert.equal(doc.title, 'scan-042')
  assert.equal(doc.discipline, 'Estructuras')
})

test('Clasifica documentos de construcción y conserva opciones editables', () => {
  for (const [name, type, area] of [
    ['NCh433:1996', 'Normativa', 'General'],
    ['OGUC', 'Normativa', 'General'],
    ['Memoria de cálculo estructural', 'Memoria de cálculo', 'Estructuras'],
    ['Informe de instalación sanitaria', 'Informe', 'Sanitaria'],
    ['Acta reunión electricidad', 'Acta', 'Electricidad'],
    ['Contrato de obras civiles', 'Contrato', 'Obras civiles'],
    ['Ficha técnica extractor HVAC', 'Ficha técnica', 'Ventilación'],
    ['Presupuesto de carpintería', 'Presupuesto', 'Carpintería'],
    ['Manual red húmeda', 'Referencia', 'Protección contra incendios'],
    ['EE.TT. instalaciones eléctricas', 'Especificaciones técnicas', 'Electricidad'],
  ]) {
    const doc = classifyPdf('scan.pdf', name)
    assert.equal(doc.type, type, name)
    assert.equal(doc.discipline, area, name)
    assert.ok(documentTypes.includes(doc.type))
    assert.ok(disciplines.includes(doc.discipline))
    assert.equal(doc.rev, '')
  }
})

test('Una fecha, un escaneo o texto dañado no justifican inventar código ni revisión', () => {
  for (const value of ['', '� □ □ 2024', null as unknown as string]) {
    const doc = classifyPdf('IMG_2025_01.pdf', value)
    assert.equal(doc.code, '')
    assert.equal(doc.rev, '')
    assert.equal(doc.type, 'Otro')
    assert.equal(doc.discipline, 'General')
    assert.ok(doc.reason)
  }
})

test('Las referencias en el cuerpo no sustituyen el identificador del documento', () => {
  const doc = classifyPdf('documento.pdf', 'Informe de obra. Consultar plano A-103 y norma NCh433.')
  assert.equal(doc.code, '')
  assert.equal(doc.type, 'Informe')
  assert.equal(classifyPdf('NCh170.Of.1985.pdf', '').code, 'NCH170.OF.1985')
  assert.equal(classifyPdf('A_103_05.pdf', '').rev, '05')
})

test('No toma abreviaturas de instalaciones, fechas ni la línea siguiente como revisión', () => {
  for (const text of [
    'REVISIÓN \nD.O.M.\nREVISOR',
    'REVISIÓN D.O.M.',
    'RH Termo eléctrico',
    'Rp Revestimiento de piso Rc',
    'Cartón Rh: 12,5mm',
    'R 12 mm',
    'Rev. 08/11/2025',
    'Versión 2.4',
  ]) {
    assert.equal(classifyPdf('Plano.pdf', text).rev, '', text)
  }
  for (const [file, rev] of [
    ['A-103_R02.pdf', '02'],
    ['EETT Rev.B.pdf', 'B'],
    ['plano revision 01.pdf', '01'],
    ['plano versión A2.pdf', 'A2'],
  ]) {
    assert.equal(classifyPdf(file, 'RH').rev, rev)
  }
})

test('Una revisión en el rótulo respeta la geometría y los conflictos requieren confirmación', () => {
  const run = (str: string, x: number, y: number) => ({
    str,
    transform: [10, 0, 0, 10, x, y],
    width: 44,
    height: 10,
  })
  const items = [run('REVISIÓN', 578, -469), run('D.O.M.', 631, -440), run('02', 750, -469)]
  assert.deepEqual(revisionCells(items), [])
  const cells = revisionCells([...items, run('01', 631, -468)])
  assert.deepEqual(cells, ['01'])
  const result = classifyPdf('plano.pdf', 'REVISIÓN\nD.O.M.\n01', undefined, cells)
  assert.equal(result.rev, '01')
  const conflict = classifyPdf('A-103-05.pdf', '', undefined, cells)
  assert.equal(conflict.rev, '')
  assert.equal(conflict.revisionConflict, true)
  assert.equal(classifyPdf('A-103-05.pdf', 'Rev. 05').rev, '05')
})

test('El índice de las especificaciones y las citas de las bases no desplazan la identificación del archivo', () => {
  const spec = classifyPdf(
    'EETT-01 Especificaciones técnicas completas.pdf',
    'Contenido: terminaciones, electricidad, agua potable.',
  )
  assert.equal(spec.code, 'EETT-01')
  assert.equal(spec.type, 'Especificaciones técnicas')
  assert.equal(spec.discipline, 'General')
  const bases = classifyPdf(
    'BA-01 Bases administrativas.pdf',
    'Se adjuntan especificaciones técnicas de arquitectura.',
  )
  assert.equal(bases.type, 'Bases administrativas')
  assert.equal(bases.discipline, 'General')
  assert.equal(classifyPdf('Plano.pdf', '', 'C:\\Trabajo\\Original.pdf').title, 'Plano')
})
