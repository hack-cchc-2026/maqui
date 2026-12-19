import { dateOnly, followEvent, impacts, priorities, outcomes } from '../lib/rdi-form'
import fontkit from '@pdf-lib/fontkit'
import { PDFDocument, rgb, type PDFPage, type PDFImage, type PDFFont } from 'pdf-lib'
import { roles, type Site, type Rdi, type Source } from '../lib/types'
import { pdfFonts } from './pdf-samples'

const ink = rgb(0.066, 0.176, 0.263),
  teal = rgb(0, 0.41, 0.38),
  dim = rgb(0.25, 0.34, 0.41)
const wash = rgb(0.93, 0.97, 0.96),
  grey = rgb(0.8, 0.85, 0.87),
  white = rgb(1, 1, 1)
const left = 24,
  width = 547,
  end = 800
const dateTime = new Intl.DateTimeFormat('es-CL', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'America/Santiago',
})
export const date = (value: string) => dateTime.format(new Date(value))

export function typesetter(font: PDFFont) {
  const chars = new Set(font.getCharacterSet())
  const widths = new Map<string, number>()
  function units(char: string) {
    const size = widths.get(char) ?? font.widthOfTextAtSize(char, 1)
    widths.set(char, size)
    return size
  }
  function wrap(value: string, size: number, max: number) {
    const lines: string[] = []
    for (const paragraph of value.normalize('NFC').replace(/\r\n?/gu, '\n').split('\n')) {
      let current = '',
        length = 0
      for (const token of paragraph.split(/\s+/gu).filter(Boolean)) {
        // Conservar en forma inequívoca incluso caracteres ajenos a la fuente.
        const word = Array.from(token, (char) => {
          const code = char.codePointAt(0)!
          return chars.has(code) ? char : '[U+' + code.toString(16).toUpperCase().padStart(4, '0') + ']'
        }).join('')
        const extra = Array.from(' ' + word).reduce((w, c) => w + units(c), 0)
        if (current && (length + extra) * size > max) {
          lines.push(current)
          current = ''
          length = 0
        }
        if (current) {
          current += ' '
          length += units(' ')
        }
        for (const char of word) {
          if ((length + units(char)) * size > max) {
            lines.push(current)
            current = ''
            length = 0
          }
          current += char
          length += units(char)
        }
      }
      lines.push(current)
    }
    return lines
  }
  return wrap
}

export type DetailReader = (s: Source) => Promise<string>
export async function renderRdi(
  rdi: Rdi,
  site: Site,
  annex = false,
  readDetail?: DetailReader,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  const [regular, bold] = await Promise.all(
    (await pdfFonts()).map((bytes) => pdf.embedFont(bytes, { subset: true })),
  )
  const wrap = typesetter(regular),
    wrapBold = typesetter(bold)
  const { content: c, version, issuedAt } = rdi
  const folio = rdi.folio || 'Vista previa'
  pdf.setTitle(folio + ' · ' + site.name)
  pdf.setAuthor('RDI Facil')
  pdf.setLanguage('es-CL')
  const form = c.form ?? {}
  const tracking = followEvent(rdi)
  const follow = tracking?.follow
  const sources = c.sources.filter((s) => s.kind === 'used')
  const details = sources.filter((s) => s.attached)
  const extras: { heading: string; value: string }[] = []
  const lineColor = rgb(0.37, 0.46, 0.51)
  let page: PDFPage = pdf.addPage([595, 842])
  const cover = page
  function box(x: number, y: number, w: number, h: number, color = white) {
    page.drawRectangle({
      x,
      y: 842 - y - h,
      width: w,
      height: h,
      color,
      borderColor: lineColor,
      borderWidth: 0.55,
    })
  }
  function rule(x: number, y: number, w: number, h = 0) {
    page.drawLine({
      start: { x, y: 842 - y },
      end: { x: x + w, y: 842 - y - h },
      color: lineColor,
      thickness: 0.45,
    })
  }
  function draw(s: string, x: number, y: number, size = 9, font = regular, color = ink) {
    page.drawText(s, { x, y: 842 - y, size, font, color })
  }
  // Do not clip, abbreviate a technical value or break an identifier in a cell.
  // If the full field won't fit, put its text under the same heading in the annex.
  function block(
    heading: string,
    value: string | undefined,
    x: number,
    y: number,
    w: number,
    h: number,
    size = 9,
    font = regular,
    color = ink,
  ) {
    if (!value?.trim()) return
    for (let n = size; n >= 7; n -= 0.5) {
      const lines = (font === bold ? wrapBold : wrap)(value, n, w)
      if (lines.length * (n + 1.7) > h + 0.1) continue
      if (lines.some((l) => font.widthOfTextAtSize(l, n) > w + 0.1)) continue
      const top = y + (h - lines.length * (n + 1.7)) / 2 + n
      lines.forEach((line, i) => draw(line, x, top + i * (n + 1.7), n, font, color))
      return
    }
    if (page === cover) extras.push({ heading, value })
    draw(page === cover ? 'Ver anexo' : 'Ver ficha', x, y + h / 2 + 2.5, 7, bold, teal)
  }
  function label(s: string, x: number, y: number) {
    draw(s, x, y, 7.5, bold, dim)
  }
  function field(
    s: string,
    v: string | undefined,
    x: number,
    y: number,
    w: number,
    labelWidth: number,
    h = 15,
  ) {
    label(s, x + 6, y + h / 2 + 2.6)
    if (!v?.trim())
      page.drawLine({
        start: { x: x + labelWidth, y: 842 - y - h + 2.3 },
        end: { x: x + w - 7, y: 842 - y - h + 2.3 },
        color: grey,
        thickness: 0.5,
      })
    block(s, v, x + labelWidth, y, w - labelWidth - 5, h, 8.6)
  }
  function band(letter: string, heading: string, note: string, y: number) {
    box(left, y, width, 17, wash)
    page.drawRectangle({ x: left, y: 842 - y - 17, width: 23, height: 17, color: teal })
    draw(letter, left + 8, y + 12, 10, bold, white)
    draw(heading, left + 30, y + 11.8, 9, bold, ink)
    draw(note, left + width - 7 - regular.widthOfTextAtSize(note, 7.5), y + 11.5, 7.5, regular, dim)
  }
  function check(x: number, y: number, name: string, checked: boolean) {
    box(x, y, 7.5, 7.5)
    if (checked) {
      page.drawLine({
        start: { x: x + 1.3, y: 842 - y - 3.6 },
        end: { x: x + 3.2, y: 842 - y - 6 },
        color: teal,
        thickness: 1.35,
      })
      page.drawLine({
        start: { x: x + 3.2, y: 842 - y - 6 },
        end: { x: x + 6.6, y: 842 - y - 1.4 },
        color: teal,
        thickness: 1.35,
      })
    }
    draw(name, x + 11, y + 6.6, 8, regular)
  }
  function header(extra = '') {
    box(left, 22, width, 46)
    rule(147, 22, 0, 46)
    rule(438, 22, 0, 46)
    if (form.company) block('Empresa', form.company, 30, 24, 111, 42, 11, bold, teal)
    else {
      page.drawSvgPath(
        'M4 11 L20 3 L36 11 L30 14 L20 9 L10 14 L10 32 L4 29 Z M14 17 L20 14 L20 37 L14 34 Z M24 19 L30 16 L30 31 L24 34 Z',
        { x: 31, y: 842 - 32, scale: 0.64, color: teal },
      )
      draw('RDI', 60, 50, 15, bold)
      draw('Facil', 91, 50, 15, regular, teal)
    }
    draw('Requerimiento de Información', 165, 44, 15, bold)
    draw(
      follow ? 'COPIA DE SEGUIMIENTO' : extra || (annex ? 'ANEXO DE LA PLANTILLA' : 'FORMULARIO DE OBRA'),
      165,
      57,
      7.5,
      bold,
      teal,
    )
    block('Folio', folio, 446, 25, 80, 18, 13, bold)
    draw('Rev. ' + version, 527, 38, 8, bold, dim)
    rule(438, 46, 133)
    draw(issuedAt ? date(issuedAt) : 'Sin emitir', 446, 60, 9, regular)
  }
  function newPage(title: string) {
    page = pdf.addPage([595, 842])
    header('ANEXO DOCUMENTAL')
    block('Obra', site.name, 25, 72, width - 2, 22, 9, bold, teal)
    box(left, 99, width, 19, wash)
    draw(title, left + 7, 112, 9, bold)
  }
  async function imageOf(s: Source) {
    if (!readDetail || !s.rect) throw Error('Falta el plano del recorte adjunto.')
    return pdf.embedPng(await readDetail(s))
  }
  function picture(s: Source, image: PDFImage, x: number, y: number, w: number, h: number) {
    const fit = image.scaleToFit(w, h)
    const start = x + (w - fit.width) / 2,
      bottom = 842 - y - (h + fit.height) / 2
    page.drawImage(image, { x: start, y: bottom, ...fit })
    for (const [mx, my, mw, mh] of s.marks ?? []) {
      page.drawRectangle({
        x: start + mx * fit.width,
        y: bottom + (1 - my - mh) * fit.height,
        width: mw * fit.width,
        height: mh * fit.height,
        borderColor: rgb(0.71, 0.32, 0),
        borderWidth: w > 300 ? 0.9 : 0.65,
      })
    }
  }
  const ref = (s: Source) => s.code + ' / Rev. ' + s.rev + ' / Pág. ' + s.page
  const first = details.length ? await imageOf(details[0]) : undefined

  header()
  band('A', 'Solicitud de información', 'Completa el emisor', 68)
  box(24, 85, 345, 108)
  box(369, 85, 202, 108)
  label('A.1   IDENTIFICACIÓN DEL TEMA', 30, 97)
  field('Proyecto', site.name, 24, 100, 345, 62, 17)
  field('ID proyecto', form.projectId, 24, 117, 167, 62)
  field('N.º contrato', form.contractId, 191, 117, 178, 63)
  field('Contrato', form.contract, 24, 132, 345, 62)
  field('Especialidad', c.disciplines, 24, 147, 345, 62)
  field('Ubicación', c.location, 24, 162, 345, 62)
  label('Materia', 30, 187)
  block('Materia', c.subject || 'Asunto por definir', 86, 176, 277, 16, 9, bold)
  label('A.2   IDENTIFICACIÓN DEL EMISOR', 375, 97)
  field('Nombre', rdi.author.name, 369, 100, 202, 54, 19)
  field('Cargo', roles[rdi.author.role], 369, 119, 202, 54)
  field('Emisión', issuedAt ? date(issuedAt) : 'Sin emitir', 369, 134, 202, 54)
  field('Dirigida a', form.recipient, 369, 149, 202, 54, 22)
  field('Elemento', c.element, 369, 171, 202, 54, 21)
  box(24, 193, 547, 20)
  label('A.3   PRIORIDAD', 30, 206)
  priorities.forEach((p, i) => check(121 + i * 60, 199, p, p === form.priority))
  rule(312, 193, 0, 20)
  field('Fecha requerida de respuesta', dateOnly(form.required), 312, 193, 259, 143, 20)

  box(24, 213, 547, 265)
  label('A.4   DESCRIPCIÓN', 30, 226)
  block('Observación del profesional', c.text, 31, 229, 532, 26, 9)
  const summary = c.background
    .split('\n')
    .filter((l) => !sources.some((s) => l === s.code + ' pág. ' + s.page + ' — ' + s.value))
    .join('\n')
  block('Antecedentes', [summary, c.pending].filter(Boolean).join('\n'), 31, 257, 532, 43, 9)
  box(24, 304, 547, 39, wash)
  label('CONSULTA', 31, 326)
  block('Consulta formal', c.question || 'Pregunta pendiente de redacción.', 89, 306, 475, 35, 10, bold)
  const firstWidth = first ? 267 : 0
  if (first) {
    rule(291, 343, 0, 135)
    block('Detalle', 'Detalle · ' + ref(details[0]), 31, 346, 253, 12, 8, bold, teal)
    picture(details[0], first, 31, 360, 253, 112)
  }
  const rx = 31 + firstWidth,
    rw = 532 - firstWidth
  label('REFERENCIAS Y RESPALDOS', rx, 356)
  if (!sources.length) draw('Sin fuentes verificadas.', rx, 376, 8)
  const rows = Math.min(3, sources.length)
  const rowHeight = Math.min(57, Math.floor((sources.length > rows ? 100 : 114) / Math.max(1, rows)))
  for (const [i, s] of sources.entries()) {
    const note = s.criterion && s.note === 'Referencias de medición' ? '' : s.note
    const text = [s.value, s.criterion && !note.includes(s.criterion) ? s.criterion : '', note]
      .filter(Boolean)
      .join('\n')
    if (i >= rows) {
      extras.push({ heading: 'Referencia documental', value: ref(s) + '\n' + text })
      continue
    }
    const top = 360 + i * rowHeight
    if (i) rule(rx, top, rw)
    block('Referencia', ref(s), rx, top + 1, rw, 12, 8.6, bold, teal)
    block('Lectura de ' + s.code, text, rx, top + 13, rw, rowHeight - 14, 8.4)
  }
  if (sources.length > rows) draw('Más referencias en el anexo', rx, 475, 7, bold, teal)
  box(24, 478, 547, 21)
  label('A.5   ADJUNTOS', 30, 491)
  check(107, 485, 'Incluye', !!details.length || !!form.attachments || Number(form.pages) > 0)
  block(
    'Adjuntos y referencias adicionales',
    [
      details.length
        ? details.length === 1
          ? 'Recorte de ' + details[0].code
          : details.length + ' recortes'
        : '',
      form.attachments,
      form.references ? 'Ref. ' + form.references : '',
      form.pages ? 'Págs. externas: ' + form.pages : '',
    ]
      .filter(Boolean)
      .join(' · '),
    161,
    479,
    305,
    19,
    8,
  )
  label('Págs. anexas', 474, 491)
  box(24, 499, 547, 21)
  label('A.6   INCIDENCIA', 30, 512)
  impacts.forEach((s, i) => check(118 + i * 60, 506, s, !!form.impacts?.includes(s)))
  block('Detalle de incidencia', form.impactNote, 298, 500, 266, 19, 8)
  box(24, 520, 547, 49)
  const signers = ['office', 'admin', 'field'] as const
  for (const [i, role] of signers.entries()) {
    const x = 24 + i * 182
    if (i) rule(x, 520, 0, 49)
    const sign = rdi.signatures.findLast((s) => s.by.role === role)
    label(['A.7   OFICINA TÉCNICA', 'ADMINISTRACIÓN DE OBRA', 'A.8   TOMA DE CONOCIMIENTO'][i], x + 6, 532)
    if (sign) {
      block('Firma · ' + roles[role], sign.by.name, x + 6, 534, 170, 17, 9, bold)
      draw('v' + sign.version + '   /   ' + date(sign.at), x + 6, 562, 8)
    } else {
      rule(x + 7, 552, 166)
      draw('Firma y fecha', x + 7, 563, 7.5, regular, dim)
    }
  }

  band('B', 'Respuesta a la solicitud', 'Completa quien responde', 569)
  box(24, 586, 547, 62)
  label('B.1   RESPUESTA', 30, 598)
  block('Respuesta recibida', follow?.answer, 31, 600, 532, 45, 9)
  box(24, 648, 228, 43)
  label('B.2   ANTECEDENTES ADJUNTOS', 30, 660)
  block(
    'Anexos de respuesta',
    [follow?.attachments, follow?.pages ? 'Páginas: ' + follow.pages : ''].filter(Boolean).join(' · '),
    31,
    662,
    215,
    26,
    8,
  )
  box(252, 648, 319, 43)
  label('B.3   IDENTIFICACIÓN DE QUIEN RESPONDE', 258, 660)
  field('Nombre', follow?.responder, 252, 662, 190, 45, 14)
  field('Fecha', dateOnly(follow?.date), 442, 662, 129, 37, 14)
  field('Cargo', follow?.position, 252, 676, 160, 45, 14)
  field('Firma', follow?.signature, 412, 676, 159, 38, 14)

  band('C', 'Análisis de respuesta y distribución', 'Completa el equipo de obra', 691)
  box(24, 708, 547, 43)
  label('C.1   EVALUACIÓN', 30, 721)
  outcomes.forEach((s, i) => check([113, 167, 234][i], 714, s, s === follow?.outcome))
  check(347, 714, 'Genera nueva RDI', !!follow?.newRdi)
  check(455, 714, 'Modifica la obra', !!follow?.modifies)
  field('Responsable', follow?.reviewer, 24, 727, 200, 62, 22)
  field('Fecha', dateOnly(follow?.reviewDate), 224, 727, 111, 37, 22)
  field('Revisión', follow?.review, 335, 727, 236, 45, 22)
  box(24, 751, 547, 52)
  label('C.2   DISTRIBUCIÓN', 30, 763)
  const recipients = follow?.distribution ?? []
  for (let i = 0; i < 2; i++) {
    const x = 24 + 273 * i
    if (i) rule(x, 751, 0, 52)
    rule(x + 126, 767, 0, 36)
    rule(x + 193, 767, 0, 36)
    ;['Nombre', 'Fecha', 'Firma'].forEach((s, j) => label(s, x + [6, 132, 199][j], 776))
    for (let j = 0; j < 2; j++) {
      const y = 777 + j * 13
      if (j) rule(x, y, 273)
      const d = recipients[i * 2 + j]
      if (!d) continue
      block('Destinatario', d.name, x + 6, y, 120, 13, 8)
      block('Fecha', dateOnly(d.date), x + 132, y, 63, 13, 8)
      block('Firma de ' + d.name, d.signature, x + 199, y, 69, 13, 8)
    }
  }
  if (recipients.length > 4) {
    draw('Ver anexo', 189, 763, 7.5, bold, teal)
    extras.push({
      heading: 'Distribución completa',
      value: recipients
        .map((d) => [d.name, dateOnly(d.date), d.signature].filter(Boolean).join(' · '))
        .join('\n'),
    })
  }
  // Long fields remain complete in the annex. Never emit a truncated question.
  let y = end
  for (const { heading, value } of extras) {
    if (y + 40 > end) {
      newPage('ANTECEDENTES COMPLEMENTARIOS')
      y = 137
    }
    for (const line of wrapBold(heading, 10, width - 10)) {
      if (y + 20 > end) {
        newPage('ANTECEDENTES COMPLEMENTARIOS')
        y = 137
      }
      draw(line, left + 4, y, 10, bold, teal)
      y += 15
    }
    for (const line of wrap(value, 10, width - 10)) {
      if (y + 13 > end) {
        newPage('ANTECEDENTES COMPLEMENTARIOS')
        y = 137
      }
      draw(line, left + 4, y, 10)
      y += 13
    }
    y += 13
  }
  for (const [i, s] of details.entries()) {
    const image = i === 0 ? first! : await imageOf(s)
    newPage('RECORTE DEL PLANO   /   ' + (i + 1) + ' DE ' + details.length)
    block('Referencia', ref(s), 30, 124, 535, 25, 11, bold, teal)
    box(24, 154, 547, 395)
    picture(s, image, 30, 160, 535, 383)
    label('LECTURA DEL DETALLE', 30, 568)
    block('Detalle del plano', s.value || s.note, 30, 572, 530, 32, 10, bold)
    let top = 614
    for (const source of sources.filter((v) => v !== s).slice(0, 2)) {
      rule(24, top, width)
      block('Referencia', ref(source), 30, top + 2, 535, 16, 9, bold, teal)
      block('Lectura', source.value || source.note, 30, top + 20, 535, 33, 9)
      top += 56
    }
    rule(24, top, width)
    label('CONSULTA', 30, top + 16)
    block('Consulta formal', c.question, 30, top + 19, 535, 48, 10, bold)
  }
  const pages = pdf.getPages()
  page = cover
  draw(String(pages.length - 1), 548, 492, 9, bold)
  pages.forEach((current, index) => {
    page = current
    const footer = tracking
      ? 'Seguimiento registrado el ' + date(tracking.at)
      : process.env.RDIF_TEST_FIXTURES === '1'
        ? 'Ensayo con datos ficticios'
        : 'Aprobaciones internas'
    draw(footer + '   /   Horas de Santiago de Chile', 24, 820, 8, regular, dim)
    draw('Pág. ' + (index + 1) + ' de ' + pages.length, 505, 820, 8, bold, dim)
  })
  return pdf.save()
}
