import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyPdf,
  disciplines,
  documentTypes,
  revisionCells,
  suggestPdf,
  titleBlockCells,
} from '../lib/catalog'
import { displayRevision } from '../lib/revision'

test('Reconoce planos vectoriales sin capa de texto de la obra de ejemplo', () => {
  const doc = classifyPdf('A-103-05.pdf', '')
  assert.equal(doc.type, 'Plano')
  assert.equal(doc.discipline, 'Arquitectura')
  assert.equal(doc.code, 'ARQ-A-103')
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
  assert.equal(doc.code, 'EST-E-203')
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

test('Solo sugiere 0 cuando no hay revisión y conserva las cifras y discrepancias explícitas', () => {
  const inferred = suggestPdf('Plano.pdf', '')
  assert.equal(inferred.data.rev, '0')
  assert.equal(inferred.automaticRev, true)
  for (const rev of ['0', '00', '05', 'B']) {
    const printed = suggestPdf('Plano.pdf', '', undefined, [rev])
    assert.equal(printed.data.rev, rev)
    assert.equal(printed.automaticRev, false)
    assert.equal(displayRevision(rev), rev)
  }
  const conflict = suggestPdf('Plano.pdf', '', undefined, ['0', 'B'])
  assert.equal(conflict.data.rev, '')
  assert.equal(conflict.data.revisionConflict, true)
  assert.equal(conflict.automaticRev, false)
  for (const rev of ['', 'SR', ' sr ']) assert.equal(displayRevision(rev), '0')
})

test('Identifica la lámina dentro del nombre sin tomar su número como revisión', () => {
  for (const [name, code, area, rev] of [
    ['ARQ_A1 Plano-Plano general-.pdf', 'ARQ-A1', 'Arquitectura', '0'],
    ['arq_a2 Planta_REV.01.pdf', 'ARQ-A2', 'Arquitectura', '01'],
    ['ARQ_C1 Plano-Detalles-.pdf', 'ARQ-C1', 'Arquitectura', '0'],
    ['ARQ_C02-04.pdf', 'ARQ-C02', 'Arquitectura', '04'],
    ['ARQ_AU Plano-Accesibilidad.pdf', 'ARQ-AU', 'Arquitectura', '0'],
    ['EST_Edificio estructura-Plano - B3.pdf', 'EST-B3', 'Estructuras', '0'],
    ['SAN.-PLANO  AP -  1 de 2.pdf', 'SAN-AP-01', 'Sanitaria', '0'],
    ['SAN.-PLANO AS -  2 de 2.pdf', 'SAN-AS-02', 'Sanitaria', '0'],
    ['EL12 Plano.pdf', 'ELEC-EL12', 'Electricidad', '0'],
    ['ARQ_A103_R02.pdf', 'ARQ-A103', 'Arquitectura', '02'],
    ['A-103-05.pdf', 'ARQ-A-103', 'Arquitectura', '05'],
  ]) {
    const { data } = suggestPdf(name, 'FORMATO A1')
    assert.deepEqual([data.code, data.discipline, data.rev, data.type], [code, area, rev, 'Plano'], name)
  }
  assert.equal(classifyPdf('ARQ-DET-012.pdf', '').code, 'ARQ-DET-012')
  assert.equal(classifyPdf('SAN-AP-01.pdf', '').code, 'SAN-AP-01')
  for (const name of [
    'IMG_2025_01.pdf',
    'Formato A1.pdf',
    'plano.pdf',
    'detalle A2.pdf',
    'scan-001.pdf',
    'ARQ_Resumen.pdf',
  ]) {
    assert.equal(classifyPdf(name, 'FORMATO A1. Ver plano A2 y detalle C1.').code, '', name)
  }
})

test('La casilla Lámina se lee por posición, separada de Formato, y señala discrepancias', () => {
  const run = (str: string, x: number, y: number) => ({
    str,
    transform: [10, 0, 0, 10, x, y],
    width: 38,
    height: 10,
  })
  const { codes, revisions } = titleBlockCells([
    run('Lámina A3', 100, 100),
    run('Lámina C1', 230, 160),
    run('LÁMINA', 578, 503),
    run('FORMATO', 578, 486),
    run('A2', 692, 486),
    run('REVISIÓN', 578, 537),
    run('A1', 690, 502),
    run('01', 631, 537),
  ])
  assert.deepEqual(codes, ['A1'])
  assert.deepEqual(revisions, ['01'])
  const read = (name: string) => classifyPdf(name, 'FORMATO A2', undefined, revisions, codes)
  assert.equal(read('scan.pdf').code, 'ARQ-A1')
  assert.equal(read('ARQ_A1 Plano.pdf').code, 'ARQ-A1')
  assert.equal(read('ARQ-01 Plano.pdf').codeConflict, true)
  assert.match(read('ARQ_A1 Plano.pdf').reason, /Revisión 01 leída en el cajetín/)
  assert.equal(read('ARQ_A1 Plano.pdf').rev, '01')
  assert.equal(read('ARQ_A2 Plano.pdf').code, '')
  assert.equal(read('ARQ_A2 Plano.pdf').codeConflict, true)
  assert.match(read('ARQ_A2 Plano.pdf').reason, /A2, A1/)
  assert.equal(classifyPdf('ARQ_C1 Plano.pdf', '', undefined, [], ['C-01']).code, 'ARQ-C-01')
  assert.equal(classifyPdf('ARQ_C1 Plano.pdf', '', undefined, [], ['A-07']).codeConflict, true)
  assert.equal(read('ARQ_A1 Rev.B.pdf').revisionConflict, true)
  assert.deepEqual(titleBlockCells([run('Lámina: C4', 10, 20)]).codes, ['C4'])
  const rotated = [run('LAMINA', 200, 20), run('B1', 200, 130)].map((item) => ({
    ...item,
    transform: [0, 10, -10, 0, ...item.transform.slice(4)],
  }))
  assert.deepEqual(titleBlockCells(rotated).codes, ['B1'])
  assert.deepEqual(titleBlockCells([run('LÁMINA', 578, 503), run('A2', 692, 486)]).codes, [])
})

test('Cada especialidad mantiene la serie y el número impresos, sin repetir el prefijo', () => {
  for (const prefix of ['ARQ', 'EST', 'SAN', 'ELEC', 'HVAC', 'TER', 'CARP', 'GAS', 'PCI', 'TOPO', 'OC']) {
    for (const label of ['X1', 'X-01', 'X001', 'X101']) {
      const name = prefix + '_' + label + ' Plano.pdf'
      assert.equal(classifyPdf(name, '', undefined, [], [label]).code, prefix + '-' + label, name)
      assert.equal(
        classifyPdf(prefix + '-' + label + '.pdf', '', undefined, [], [label]).code,
        prefix + '-' + label,
        name,
      )
    }
  }
  assert.equal(classifyPdf('ARQ_A1 Plano.pdf', '', undefined, [], ['A01']).code, 'ARQ-A01')
  assert.equal(classifyPdf('ARQ_A1 Plano.pdf', '', undefined, [], ['A101']).code, '')
  assert.equal(classifyPdf('ELEC_Instalación eléctrica.pdf', 'FORMATO A1').code, '')
})
