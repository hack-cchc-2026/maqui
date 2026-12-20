import { MAX_DOCUMENT_BYTES } from '../lib/document-limits'
import { rdiDescription } from '../lib/rdi-description'
import { documentSources, precedenceNote } from '../lib/precedence'
import { dateOnly, followEvent, issuer, issuedForm } from '../lib/rdi-form'
import fontkit from '@pdf-lib/fontkit'
import { PDFDocument, PDFName, PDFNumber, rgb } from 'pdf-lib'
import type { Template } from '../lib/template'
import type { Rdi, Site } from '../lib/types'
import { inspectPdf } from './pdf'
import { date, referenceLabels, renderRdi, typesetter, type DetailReader } from './pdf-emit'
import { pdfFonts } from './pdf-samples'

async function background(bytes: Uint8Array) {
  if (bytes.length > MAX_DOCUMENT_BYTES) throw new Error('La plantilla supera 16 MiB.')
  if (Buffer.from(bytes.subarray(0, 5)).toString() !== '%PDF-') throw new Error('Encabezado PDF inválido.')
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false }).catch(() => {
    throw new Error('Usa una plantilla PDF válida y sin cifrado.')
  })
  if (pdf.getPageCount() !== 1) throw new Error('La plantilla debe tener una sola página.')
  const page = pdf.getPage(0)
  if (page.getRotation().angle !== 0) throw new Error('Usa una plantilla sin rotación.')
  // PDF.js dibuja la intersección visible de CropBox y MediaBox en unidades físicas.
  const media = page.getMediaBox()
  const crop = page.getCropBox()
  const unit = page.node.lookupMaybe(PDFName.of('UserUnit'), PDFNumber)?.asNumber() ?? 1
  const width = (Math.min(media.x + media.width, crop.x + crop.width) - Math.max(media.x, crop.x)) * unit
  const height = (Math.min(media.y + media.height, crop.y + crop.height) - Math.max(media.y, crop.y)) * unit
  if (![width, height, media.width * unit, media.height * unit].every((v) => v >= 216 && v <= 3600))
    throw new Error('Cada lado de la plantilla debe medir entre 216 y 3600 puntos.')
  const { image, pages } = await inspectPdf(bytes, 1)
  if (pages !== 1) throw new Error('La plantilla debe tener una sola página.')
  return { width, height, image }
}

export async function validateTemplatePdf(bytes: Uint8Array): Promise<void> {
  await background(bytes)
}

export async function renderCorporate(
  r: Rdi,
  site: Site,
  template: Template,
  bytes: Uint8Array,
  readDetail?: DetailReader,
): Promise<Uint8Array> {
  const { width, height, image } = await background(bytes)
  // Solo el mapa de bits procede del archivo subido. Nunca importar sus objetos ni acciones.
  const pdf = await PDFDocument.load(await renderRdi(r, site, true, readDetail))
  pdf.registerFontkit(fontkit)
  const font = await pdf.embedFont((await pdfFonts())[0], { subset: true })
  const wrap = typesetter(font)
  const page = pdf.insertPage(0, [width, height])
  // Reservar el pie fuera del formulario, manteniendo la proporción y las posiciones relativas.
  const footer = 15
  const h = height - footer
  const w = (width * h) / height
  const left = (width - w) / 2
  page.drawImage(await pdf.embedPng(image), { x: left, y: footer, width: w, height: h })
  const precedence = precedenceNote(documentSources(r))
  const form = issuedForm(r),
    follow = followEvent(r)?.follow
  const description = rdiDescription(r.content.background, r.content.text, r.content.sources)
  const values = {
    company: form?.company || '',
    projectId: form?.projectId || '',
    contract: '',
    contractId: '',
    recipient: form?.recipient || '',
    priority: form?.priority || '',
    required: dateOnly(form?.required),
    references: form?.references || '',
    attachments: form?.attachments || '',
    impacts: [form?.impacts?.join(', '), form?.impactNote].filter(Boolean).join(' · '),
    answer: follow?.answer || '',
    responder: [follow?.responder, follow?.position, dateOnly(follow?.date)].filter(Boolean).join(' · '),
    assessment: follow?.outcome || '',
    distribution: follow?.distribution?.map((d) => d.name).join(', ') || '',
    // Allowlist only printable fields. Old observation boxes receive the
    // technical narrative once if there is no separate description box.
    subject: r.content.subject,
    disciplines: r.content.disciplines,
    background: description,
    question: r.content.question,
    text: template.boxes.some((box) => box.field === 'background') ? '' : description,
    element: '',
    location: '',
    pending: '',
    site: site.name,
    author: issuer(r)?.name ?? '',
    folio: r.folio || 'Vista previa',
    date: r.issuedAt ? date(r.issuedAt) : 'Sin emitir',
    sources: referenceLabels(r.content.sources).join('\n'),
    signatures: r.signatures.map((s) => s.by.name + ' · v' + s.version + ' · ' + date(s.at)).join('\n'),
  }
  let overflow = false
  const ink = rgb(0.066, 0.176, 0.263)
  for (const {
    field,
    rect: [x, y, bw, bh],
  } of template.boxes) {
    const value = values[field].trim()
    if (!value) continue
    const available = bw * w - 2
    const top = height - y * h
    const start = left + x * w + 1
    // No publicar fragmentos ambiguos de una pregunta, medida o referencia.
    let drawn = false
    for (let size = 11; size >= 7; size--) {
      const leading = size * 1.25
      if (bh * h < leading) continue
      const lines = wrap(value, size, available)
      if (
        lines.length * leading > bh * h ||
        lines.some((line) => font.widthOfTextAtSize(line, size) > available)
      )
        continue
      lines.forEach((line, i) =>
        page.drawText(line, { font, size, x: start, y: top - size - i * leading, color: ink }),
      )
      drawn = true
      break
    }
    if (!drawn) {
      overflow = true
      const label = '*'
      const size = Math.min(9, (bh * h) / 1.25, available / font.widthOfTextAtSize(label, 1))
      page.drawText(label, { font, size, x: start, y: top - size, color: ink })
    }
  }
  const note =
    (r.folio || 'Vista previa · Sin emitir') +
    (follow ? '    /    COPIA DE SEGUIMIENTO' : '') +
    (precedence ? '    /    Prelación documental en ficha A.4' : '') +
    (overflow ? '    /    * Campo completo en la ficha' : '')
  const size = Math.min(9, (width - 10) / font.widthOfTextAtSize(note, 1))
  page.drawRectangle({ x: 0, y: 0, width, height: footer, color: ink })
  page.drawText(note, {
    font,
    size,
    x: (width - font.widthOfTextAtSize(note, size)) / 2,
    y: 4,
    color: rgb(1, 1, 1),
  })
  return pdf.save()
}
