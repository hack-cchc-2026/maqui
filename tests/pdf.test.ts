import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { loadImage } from '@napi-rs/canvas'
import { PDFDocument } from 'pdf-lib'
import type { Rdi, Content, Event } from '../lib/types'
import { samples, sampleReading, renderRdi, inspectPdf } from '../server/pdf'
import { revision05 } from '../server/pdf-samples'

const catalogue = samples()

test('Muestras estables, revisión reemplazada y nueva revisión fuera del catálogo inicial', async () => {
  const docs = await catalogue
  assert.equal(docs.length, 8)
  assert.equal(docs.find((s) => s.doc.code === 'A-103' && s.doc.current)?.doc.rev, '04')
  assert.equal(docs.find((s) => s.doc.code === 'A-103' && !s.doc.current)?.doc.rev, '03')
  assert.ok(!docs.some((s) => s.doc.rev === '05'))
  const next = await readFile('fixtures/A-103-05.pdf')
  assert.deepEqual(new Uint8Array(next), await revision05())
  assert.equal((await sampleReading(next))?.value, '1.000 mm')
  next[next.length - 1] ^= 1
  assert.equal(await sampleReading(next), undefined)
  const blurred = docs.find((s) => s.doc.code === 'A-107')!
  const detail = await sampleReading(blurred.bytes)
  assert.equal(detail?.page, 2)
  assert.equal(detail?.kind, 'blurred')
  assert.equal(detail?.value, undefined)
  const frame = docs.find((s) => s.doc.code === 'D-108')!
  assert.equal((await sampleReading(frame.bytes))?.kind, 'frame')
})

test('Render de planos sin texto y recortes medibles en PNG independientes del original', async () => {
  const docs = await catalogue
  const images = []
  for (const code of ['A-103', 'E-203']) {
    const { bytes } = docs.find((s) => s.doc.code === code && s.doc.current)!
    const reading = await sampleReading(bytes)
    assert.ok(reading && reading.rect)
    const full = await inspectPdf(bytes, 1)
    assert.equal(full.text, '')
    const page = await loadImage(full.image)
    assert.equal(page.width, 1800)
    assert.equal(page.height, 1280)
    const crop = await inspectPdf(bytes, reading.page, reading.rect)
    const region = await loadImage(crop.image)
    assert.ok(region.height >= 414 && region.height <= 415)
    assert.equal(region.width, 1800)
    images.push(crop.image)
  }
  assert.notEqual(images[0], images[1])
})

test('EETT con tabla en página 2. Citas, encabezado y recortes fuera de límites se rechazan', async () => {
  const { bytes } = (await catalogue).find((s) => s.doc.code === 'EETT')!
  const view = await inspectPdf(bytes, 2)
  assert.equal(view.pages, 2)
  assert.match(view.text, /Porcelanato gris/)
  assert.match(view.text, /Baño/)
  await assert.rejects(inspectPdf(bytes, 3), /no existe/)
  await assert.rejects(inspectPdf(bytes, 0), /comenzar en 1/)
  await assert.rejects(inspectPdf(bytes, 1, [0.8, 0.2, 0.4, 0.3]), /fuera de la página/)
  await assert.rejects(inspectPdf(bytes, 1, [0, 0, 0, 1]), /demasiado pequeño/)
  await assert.rejects(inspectPdf(new Uint8Array([1, 2, 3]), 1), /encabezado/)
  await assert.rejects(inspectPdf(Buffer.from('%PDF-1.6\n'), 1), /No se pudo abrir/)
})

const site = { id: 'robles', name: 'Edificio Los Robles' }
const at = '2026-12-19T01:40:00.000Z'
const signatures: Event[] = [
  { at, by: { role: 'field', name: 'Camila Soto', id: 'field' }, version: 2, action: 'Firma' },
  { at, by: { role: 'office', name: 'Diego Muñoz', id: 'office' }, version: 2, action: 'Firma' },
  { at, by: { role: 'admin', name: 'Valentina Rojas', id: 'admin' }, version: 3, action: 'Firma' },
]

function rdi(): Rdi {
  const content: Content = {
    text: 'El ancho del vano V-01 en el baño no coincide entre planos.',
    subject: 'Ancho del vano V-01',
    location: 'Torre B · Piso 3 · Departamento 304 · Baño',
    element: 'Vano V-01',
    disciplines: 'Arquitectura y Estructuras',
    question: '¿Cuál es el ancho de V-01 medido horizontalmente entre caras interiores en obra gruesa?',
    background: 'La diferencia es de 200 mm.',
    pending: 'Definición de la medida aplicable.',
    sources: [
      {
        code: 'A-103',
        docId: 'a-103-04',
        rev: '04',
        page: 1,
        kind: 'used',
        value: '1.200 mm',
        note: 'Ancho del vano de arquitectura.',
      },
      {
        code: 'E-203',
        docId: 'e-203-02',
        rev: '02',
        page: 1,
        kind: 'used',
        value: '1.000 mm',
        note: 'Ancho del vano de estructuras.',
      },
      { code: 'A-107', docId: 'a-107-01', rev: '01', page: 2, kind: 'discarded', note: 'Copia borrosa.' },
      { code: 'REF-01', docId: 'ref', rev: '01', page: 1, kind: 'consulted', note: 'Guía general.' },
    ],
  }
  return {
    id: 'rdi',
    issueId: 'case',
    author: signatures[0].by,
    state: 'issued',
    version: 3,
    content,
    versions: [content, content, content],
    signatures,
    events: signatures,
    updatedAt: at,
    issuedAt: at,
    folio: 'RDI-015',
    alerts: [],
  }
}

test('El PDF conserva folio, hora de Santiago y versiones individuales. Solo incluye respaldos utilizados', async () => {
  const result = await renderRdi(rdi(), site)
  const { text, pages } = await inspectPdf(result, 1)
  assert.equal(pages, 1)
  const body = text.replace(/\s+/g, ' ')
  assert.match(body, /RDI-015/)
  assert.match(body, /Requerimiento de Información/)
  assert.match(body, /¿Cuál es el ancho/)
  assert.match(body, /18-12-2026, 22:40/)
  assert.match(body, /A-103\s*\/\s*Rev\. 04\s*\/\s*Pág\. 1/)
  assert.match(body, /E-203\s*\/\s*Rev\. 02/)
  assert.match(body, /La diferencia es de 200 mm/)
  assert.doesNotMatch(body, /1\.200 mm|1\.000 mm/)
  assert.match(body, /Muñoz/)
  assert.equal(body.match(/v2/g)?.length, 2)
  assert.equal(body.match(/v3/g)?.length, 1)
  assert.match(body, /Aprobaciones internas/)
  assert.doesNotMatch(body, /datos ficticios|simulada/)
  assert.doesNotMatch(body, /A-107|REF-01|borrosa/)
})

test('Vista previa de varias páginas conserva la última línea, sin folio ni firma de terreno en ruta de oficina', async () => {
  const preview = rdi()
  delete preview.issuedAt
  delete preview.folio
  preview.state = 'approved'
  preview.author = signatures[1].by
  preview.signatures = signatures.slice(1)
  preview.content.question = '¿Cuál es la terminación del baño? '.repeat(90) + 'Fin de la consulta.'
  preview.content.subject = 'Ensayo de paginación'
  const file = await renderRdi(preview, site)
  const loaded = await PDFDocument.load(file)
  const pages = loaded.getPageCount()
  assert.ok(pages >= 2)
  const text = []
  for (let i = 1; i <= pages; i++) text.push((await inspectPdf(file, i)).text)
  const body = text.join(' ').replace(/\s+/g, ' ')
  assert.match(body, /Vista previa/)
  assert.match(body, /Sin emitir/)
  assert.match(body, /Fin de la consulta\./)
  assert.match(body, /Pág\. 2 de /)
  assert.doesNotMatch(body, /RDI-015|Jefe de terreno|Camila Soto/)
})

test('El anexo PDF reproduce solo la zona adjunta de la revisión citada y exige su original', async () => {
  const r = rdi()
  const s = r.content.sources[0]
  r.content.background =
    'La observación informa una diferencia entre el plano y la especificación.\nSegún el relato de terreno, «Texto interno».'
  r.content.pending = 'Pendiente interno'
  r.content.sources[1].rev = 'SR'
  r.content.sources[1].criterion = 'Criterio interno. '.repeat(80)
  s.attached = true
  s.rect = [0.1, 0.1, 0.4, 0.3]
  const discarded = r.content.sources[2]
  discarded.attached = true
  discarded.rect = s.rect
  const bytes = await readFile('fixtures/A-103-05.pdf')
  await assert.rejects(renderRdi(r, site), /recorte adjunto/)
  let calls = 0
  const output = await renderRdi(r, site, false, async (source) => {
    calls++
    assert.equal(source, s)
    return (await inspectPdf(bytes, s.page, s.rect)).image
  })
  assert.equal(calls, 1)
  const { pages, text } = await inspectPdf(output, 2)
  assert.equal(pages, 2)
  const first = (await inspectPdf(output, 1)).text
  assert.match(first, /Se observó una diferencia/)
  assert.match(first, /E-203\s*\/\s*Rev\. 0\s*\//)
  assert.doesNotMatch(
    first,
    /Criterio interno|Ancho del vano de estructuras|Texto interno|Pendiente interno|Ver anexo|La observación/,
  )
  assert.match(text, /LECTURA DEL DETALLE/)
  assert.doesNotMatch(text, /CONSULTA|E-203|1\.000 mm/)
  assert.match(text, /RECORTE DEL PLANO/)
  assert.match(text, /A-103\s*\/\s*Rev\. 04\s*\/\s*Pág\. 1/)
  assert.doesNotMatch(text, /A-107/)
  assert.ok((await PDFDocument.load(output)).getPage(1).node.normalizedEntries().XObject.keys().length)
})

test('El formulario A/B/C reserva los campos humanos y conserva el detalle extenso en el anexo', async () => {
  const r = rdi()
  r.content.form = {
    company: 'Constructora Ejemplo',
    contract: 'Contrato ABC',
    projectId: 'P-1234',
    priority: 'Alta',
    required: '2027-03-15',
    impacts: ['Costo'],
    impactNote: 'Consulta de valor',
  }
  const original = await renderRdi(r, site)
  const first = (await inspectPdf(original, 1)).text
  for (const part of [
    'A.1',
    'A.2',
    'A.3',
    'A.4',
    'A.5',
    'A.6',
    'A.7',
    'A.8',
    'B.1',
    'B.2',
    'B.3',
    'C.1',
    'C.2',
    'P-1234',
    '15-03-2027',
  ])
    assert.ok(first.includes(part), part)
  assert.doesNotMatch(
    first,
    /COPIA DE SEGUIMIENTO|[Cc]ontrato|Ubicación|Elemento|El ancho del vano V-01 en el baño/,
  )
  r.events = [
    ...r.events,
    {
      ...signatures[2],
      action: 'Seguimiento B y C',
      follow: {
        answer: 'Confirmación de ejemplo. '.repeat(85) + 'Última línea.',
        responder: 'Proyectista',
        date: '2027-03-14',
        distribution: Array.from({ length: 6 }, (_, i) => ({
          name: 'Destinatario ' + i,
          date: '2027-03-15',
          signature: '',
        })),
      },
    },
  ]
  const tracking = await renderRdi(r, site)
  const { pages, text } = await inspectPdf(tracking, 1)
  assert.match(text, /COPIA DE SEGUIMIENTO/)
  const extra = []
  for (let i = 2; i <= pages; i++) extra.push((await inspectPdf(tracking, i)).text)
  assert.match(extra.join(' '), /Última línea\./)
  assert.match(extra.join(' '), /Destinatario 5/)
})
