import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classifyPdf, disciplines, documentTypes } from '../lib/catalog'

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
