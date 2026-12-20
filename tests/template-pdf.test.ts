import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PDFDocument, PDFName, degrees, rgb } from 'pdf-lib'
import type { Template } from '../lib/template'
import type { Rdi } from '../lib/types'
import { command } from '../server/input'
import { advance } from '../server/workflow'
import { inspectPdf } from '../server/pdf'
import { renderCorporate, validateTemplatePdf } from '../server/template-pdf'

async function form() {
  const pdf = await PDFDocument.create()
  const page = pdf.addPage([612, 792])
  page.drawRectangle({ x: 0, y: 730, width: 612, height: 62, color: rgb(0, 0.5, 0.4) })
  page.drawText('Empresa', { x: 30, y: 750 })
  pdf.addJavaScript('example', 'void 0')
  return pdf
}

test('Plantilla de una página legible, con límites de tamaño, rotación y dimensiones', async () => {
  const pdf = await form()
  await validateTemplatePdf(await pdf.save())
  await assert.rejects(validateTemplatePdf(new Uint8Array(16 * 1024 ** 2 + 1)), /16 MiB/)
  await assert.rejects(validateTemplatePdf(new Uint8Array()), /PDF/)
  const page = pdf.getPage(0)
  page.setRotation(degrees(90))
  await assert.rejects(validateTemplatePdf(await pdf.save()), /rotación/)
  page.setRotation(degrees(0))
  page.setSize(612, 50000)
  await assert.rejects(validateTemplatePdf(await pdf.save()), /puntos/)
  pdf.addPage()
  await assert.rejects(validateTemplatePdf(await pdf.save()), /una sola página/)
})

const template: Template = {
  id: 'form',
  name: 'Formulario',
  style: 'formal',
  boxes: [
    { field: 'text', rect: [0.1, 0.65, 0.8, 0.05] },
    { field: 'element', rect: [0.1, 0.75, 0.8, 0.05] },
    { field: 'subject', rect: [0.1, 0.2, 0.8, 0.05] },
    { field: 'author', rect: [0.1, 0.12, 0.8, 0.05] },
    { field: 'priority', rect: [0.1, 0.8, 0.3, 0.05] },
    { field: 'required', rect: [0.5, 0.8, 0.3, 0.05] },
    { field: 'question', rect: [0.1, 0.3, 0.3, 0.03] },
    { field: 'sources', rect: [0.1, 0.4, 0.8, 0.08] },
    { field: 'signatures', rect: [0.1, 0.5, 0.8, 0.08] },
  ],
}
const site = { id: 'obra', name: 'Edificio' }
const at = '2026-12-18T12:00:00Z'
const rdi: Rdi = {
  id: 'r',
  issueId: 'i',
  author: { id: 'a', name: 'Ana Pérez', role: 'field' },
  state: 'draft',
  version: 1,
  updatedAt: at,
  events: [],
  versions: [],
  alerts: [],
  signatures: [],
  content: {
    subject: 'Vano del baño',
    text: 'Revisar apertura',
    location: 'Baño',
    disciplines: 'Arquitectura',
    element: 'Ventana',
    background: 'La observación informa una diferencia entre medidas.',
    pending: '',
    question: 'Medida en obra gruesa. '.repeat(100) + '¿Cuánto mide?',
    sources: [{ code: 'A-102', docId: 'd', rev: '04', page: 3, kind: 'used', note: 'Detalle de ventana' }],
  },
}

test('Vista previa sin acciones del original y con consulta íntegra en el anexo', async () => {
  const result = await renderCorporate(rdi, site, template, await (await form()).save())
  const pdf = await PDFDocument.load(result)
  assert.deepEqual(pdf.getPage(0).getSize(), { width: 612, height: 792 })
  assert.equal(pdf.catalog.has(PDFName.of('Names')), false)
  const { text, pages } = await inspectPdf(result, 1)
  assert.match(text, /Vista previa/)
  assert.match(text, /Vano del baño/)
  assert.match(text, /Se observó una diferencia entre medidas/)
  assert.doesNotMatch(text, /Revisar apertura|Ventana|La observación/)
  assert.match(text, /Campo completo en la ficha/)
  assert.doesNotMatch(text, /Ver anexo/)
  assert.doesNotMatch(text, /Empresa|Medida/)
  assert.ok(pages >= 3)
  const annex = []
  for (let page = 2; page <= pages; page++) annex.push((await inspectPdf(result, page)).text)
  assert.doesNotMatch(annex.join(' '), /Ana Pérez/)
  assert.match(annex.join(' '), /Administrador de obra/)
  assert.match(annex.join(' '), /¿Cuánto mide\?/)
  assert.match(annex.join(' '), /A-102\s*\/\s*Rev\. 04\s*\/\s*Pág\. 3/)
  assert.doesNotMatch(annex.join(' '), /Detalle de ventana/)
})

test('La carátula emitida conserva folio, referencias y firmas aunque no haya caja de folio', async () => {
  const issued: Rdi = {
    ...rdi,
    state: 'issued',
    issuedAt: at,
    folio: 'RDI-213',
    events: [
      {
        action: 'Emisión',
        at,
        by: { id: 'admin', name: 'Andrea Rojas', role: 'admin' },
        version: 1,
        emission: { priority: 'Media', required: '2027-02-28' },
      },
    ],
    content: {
      ...rdi.content,
      sources: [
        ...rdi.content.sources,
        {
          docId: 'b',
          code: 'BAG',
          rev: '1',
          kind: 'used',
          page: 9,
          precedence: true,
          note: 'Los planos prevalecen sobre las especificaciones.',
        },
      ],
    },
    signatures: [{ at, by: rdi.author, action: 'Firma', version: 1 }],
  }
  const current = { ...rdi, content: issued.content }
  const issue = { ...current.content, id: current.issueId, authorId: current.author.id }
  const edit = (sources: Rdi['content']['sources']) => {
    const input = command.parse({
      action: 'save',
      userId: current.author.id,
      siteId: site.id,
      id: current.id,
      version: 1,
      state: 'draft',
      content: { ...current.content, subject: 'Vano con ajuste', sources },
    })
    assert.ok(input.action === 'save')
    return advance(current, current.author, input, issue)?.next
  }
  assert.equal(edit(issued.content.sources)?.content.sources.length, 2)
  assert.throws(() => edit(rdi.content.sources), /prelación/)
  assert.throws(
    () => edit(issued.content.sources.map((s) => ({ ...s, note: 'Texto inventado' }))),
    /verificados/,
  )
  assert.deepEqual(edit([])?.content.sources, [])
  // Una lectura extensa y la nota de prelación antes forzaban una hoja intermedia.
  issued.content.question = '¿Qué ancho corresponde al vano?'
  const [plan] = issued.content.sources
  issued.content.sources.push(
    { ...plan, value: 'Lectura complementaria' },
    { ...plan, page: 1 },
    { ...plan, docId: 'e', code: 'EETT', rev: 'SR', page: 70, value: 'Detalle técnico extenso. '.repeat(12) },
  )
  const result = await renderCorporate(issued, site, template, await (await form()).save())
  const { text, pages } = await inspectPdf(result, 1)
  assert.equal(pages, 2)
  const standard = (await inspectPdf(result, 2)).text.replace(/\s+/g, ' ')
  for (const page of [text.replace(/\s+/g, ' '), standard]) {
    assert.equal(page.match(/A-102/g)?.length, 1)
    assert.match(page, /A-102\s*\/\s*Rev\. 04\s*\/\s*Págs\. 1, 3/)
    assert.match(page, /EETT\s*\/\s*Rev\. 0\s*\/\s*Pág\. 70/)
    assert.doesNotMatch(page, /Detalle técnico extenso|Detalle de ventana|Lectura complementaria|Continúa/)
  }
  assert.match(standard, /NOTA DE PRELACIÓN DOCUMENTAL/)
  assert.match(standard, /BAG Rev\. 1 pág\. 9/)
  assert.doesNotMatch(text, /BAG/)
  assert.match(text, /RDI-213/)
  assert.match(text, /Andrea Rojas/)
  assert.match(text, /Media/)
  assert.match(text, /28-02-2027/)
  assert.match(text, /Prelación documental/)
  assert.match(standard, /Nombre Andrea Rojas/)
  assert.match(standard, /Cargo Administrador de obra/)
  assert.match(text, /Ana Pérez/)
  assert.match(text, /A-102/)
  assert.doesNotMatch(text, /Vista previa/)
})

test('La portada corporativa conserva el recorte en el anexo de la revisión citada', async () => {
  const document = structuredClone(rdi)
  const source = document.content.sources[0]
  source.attached = true
  source.rect = [0, 0, 1, 0.1]
  source.marks = [[0, 0, 0.3, 0.2]]
  source.manualRect = [0.1, 0.05, 0.6, 0.12]
  document.content.question = '¿Qué medida se debe aplicar?'
  source.value = 'Lectura del vano'
  document.content.sources.push(
    { ...rdi.content.sources[0], docId: 'e', code: 'EETT', page: 70, value: 'Lectura extensa. '.repeat(10) },
    { ...rdi.content.sources[0], docId: 'b', code: 'BAG', precedence: true },
  )
  const bytes = await (await form()).save()
  const result = await renderCorporate(document, site, template, bytes, async (s) => {
    assert.deepEqual(s.rect, source.manualRect)
    assert.equal(s.marks, undefined)
    assert.deepEqual(source.rect, [0, 0, 1, 0.1])
    assert.equal(source.marks?.length, 1)
    return (await inspectPdf(bytes, 1, s.rect)).image
  })
  const pdf = await PDFDocument.load(result)
  assert.equal(pdf.getPageCount(), 3)
  const standard = (await inspectPdf(result, 2)).text
  assert.match(standard, /NOTA DE PRELACIÓN DOCUMENTAL/)
  assert.doesNotMatch(standard, /Lectura del vano|Lectura extensa|Continúa/)
  assert.deepEqual(pdf.getPage(0).getSize(), { width: 612, height: 792 })
  const last = await inspectPdf(result, pdf.getPageCount())
  assert.match(last.text, /Lectura del vano/)
  assert.match(last.text, /RECORTE DEL PLANO/)
  assert.match(last.text, /A-102/)
  assert.ok(
    pdf
      .getPage(pdf.getPageCount() - 1)
      .node.normalizedEntries()
      .XObject.keys().length,
  )
})
