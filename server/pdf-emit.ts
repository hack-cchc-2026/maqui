import { framedSource } from '../lib/evidence'
import { precedenceNote } from '../lib/precedence'
import { displayRevision } from '../lib/revision'
import { rdiDescription } from '../lib/rdi-description'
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
  const note = precedenceNote(c.sources)
  const sources = c.sources.filter((s) => s.kind === 'used' && !s.precedence)
  const details = sources.map(framedSource).filter((s) => s.attached)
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
    draw(page === cover ? 'Continúa' : 'Ficha', x, y + h / 2 + 2.5, 7, bold, teal)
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
  const ref = (s: Source) => s.code + ' / Rev. ' + displayRevision(s.rev) + ' / Pág. ' + s.page
  const first = details.length ? await imageOf(details[0]) : undefined

  header()
  band('A', 'Solicitud de información', 'Completa el emisor', 68)
  box(24, 85, 345, 90)
  box(369, 85, 202, 90)
  label('A.1   IDENTIFICACIÓN DEL TEMA', 30, 97)
  field('Proyecto', site.name, 24, 100, 345, 72, 18)
  field('ID proyecto', form.projectId, 24, 118, 345, 72, 18)
  field('Especialidades', c.disciplines, 24, 136, 345, 72, 18)
  label('Materia', 30, 167)
  block('Materia', c.subject, 96, 154, 267, 20, 9, bold)
  label('A.2   IDENTIFICACIÓN DEL EMISOR', 375, 97)
  field('Nombre', rdi.author.name, 369, 100, 202, 54, 18)
  field('Cargo', roles[rdi.author.role], 369, 118, 202, 54, 18)
  field('Emisión', issuedAt ? date(issuedAt) : 'Sin emitir', 369, 136, 202, 54, 18)
  field('Dirigida a', form.recipient, 369, 154, 202, 54, 20)
  box(24, 175, 547, 20)
  label('A.3   PRIORIDAD', 30, 188)
  priorities.forEach((p, i) => check(121 + i * 60, 181, p, p === form.priority))
  rule(312, 175, 0, 20)
  field('Fecha requerida de respuesta', dateOnly(form.required), 312, 175, 259, 143, 20)

  box(24, 195, 547, 241)
  label('A.4   DESCRIPCIÓN', 30, 208)
  block('Descripción', rdiDescription(c.background, c.text, sources), 31, 210, 532, 42, 9)
  box(24, 255, 547, 43, wash)
  label('CONSULTA', 31, 279)
  block('Consulta formal', c.question, 89, 257, 475, 39, 10, bold)
  const firstWidth = first ? 267 : 0
  if (first) {
    rule(291, 298, 0, 138)
    block('Detalle', 'Detalle · ' + ref(details[0]), 31, 301, 253, 12, 8, bold, teal)
    picture(details[0], first, 31, 315, 253, 115)
  }
  const rx = 31 + firstWidth,
    rw = 532 - firstWidth
  label('REFERENCIAS Y RESPALDOS', rx, 311)
  if (!sources.length) draw('Sin fuentes verificadas.', rx, 331, 8)
  // The evidence review retains the rationale. The form needs only the locator
  // and reading. Multiple readings of one page share the same locator.
  const refs = new Map<string, Set<string>>()
  for (const s of sources) {
    const key = ref(s)
    const readings = refs.get(key) ?? new Set<string>()
    // A short text-only reading may be the sole evidence for a nonnumeric
    // detail. Do not let explanatory notes generate a continuation sheet.
    const reading = s.value?.trim() || (s.note.length <= 100 && !s.note.includes('\n') ? s.note.trim() : '')
    if (reading) readings.add(reading)
    refs.set(key, readings)
  }
  const rows = Math.min(4, refs.size)
  const rowHeight = Math.min(56, Math.floor((note ? 73 : 118) / Math.max(1, rows)))
  for (const [i, [key, readings]] of [...refs].entries()) {
    const text = [...readings].join('\n')
    if (i >= rows) {
      extras.push({ heading: key, value: text })
      continue
    }
    const top = 315 + i * rowHeight
    if (i) rule(rx, top, rw)
    if (note && rowHeight < 26) {
      block(
        'Referencia',
        [key, text].filter(Boolean).join(' · '),
        rx,
        top + 1,
        rw,
        rowHeight - 2,
        8,
        bold,
        teal,
      )
      continue
    }
    block('Referencia', key, rx, top + 1, rw, 12, 8.6, bold, teal)
    block(key, text, rx, top + 13, rw, rowHeight - 14, 8.4)
  }
  if (note) {
    rule(rx, 389, rw)
    draw('NOTA DE PRELACIÓN DOCUMENTAL', rx, 399, 8, bold, rgb(0.46, 0.24, 0.04))
    block('Nota de prelación documental', note.guidance + '\n' + note.references, rx, 401, rw, 33, 8)
  }
  box(24, 436, 547, 21)
  label('A.5   ADJUNTOS', 30, 449)
  check(107, 443, 'Incluye', !!details.length || !!form.attachments || Number(form.pages) > 0)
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
    437,
    305,
    19,
    8,
  )
  label('Págs. anexas', 474, 449)
  box(24, 457, 547, 21)
  label('A.6   INCIDENCIA', 30, 470)
  impacts.forEach((s, i) => check(118 + i * 60, 464, s, !!form.impacts?.includes(s)))
  block('Detalle de incidencia', form.impactNote, 298, 458, 266, 19, 8)
  box(24, 478, 547, 49)
  const signers = ['office', 'admin', 'field'] as const
  for (const [i, role] of signers.entries()) {
    const x = 24 + i * 182
    if (i) rule(x, 478, 0, 49)
    const sign = rdi.signatures.findLast((s) => s.by.role === role)
    label(['A.7   OFICINA TÉCNICA', 'ADMINISTRACIÓN DE OBRA', 'A.8   TOMA DE CONOCIMIENTO'][i], x + 6, 490)
    if (sign) {
      block('Firma · ' + roles[role], sign.by.name, x + 6, 492, 170, 17, 9, bold)
      draw('v' + sign.version + '   /   ' + date(sign.at), x + 6, 520, 8)
    } else {
      rule(x + 7, 510, 166)
      draw('Firma y fecha', x + 7, 521, 7.5, regular, dim)
    }
  }

  band('B', 'Respuesta a la solicitud', 'Completa quien responde', 527)
  box(24, 544, 547, 62)
  label('B.1   RESPUESTA', 30, 556)
  block('Respuesta recibida', follow?.answer, 31, 558, 532, 45, 9)
  box(24, 606, 228, 43)
  label('B.2   ANTECEDENTES ADJUNTOS', 30, 618)
  block(
    'Anexos de respuesta',
    [follow?.attachments, follow?.pages ? 'Páginas: ' + follow.pages : ''].filter(Boolean).join(' · '),
    31,
    620,
    215,
    26,
    8,
  )
  box(252, 606, 319, 43)
  label('B.3   IDENTIFICACIÓN DE QUIEN RESPONDE', 258, 618)
  field('Nombre', follow?.responder, 252, 620, 190, 45, 14)
  field('Fecha', dateOnly(follow?.date), 442, 620, 129, 37, 14)
  field('Cargo', follow?.position, 252, 634, 160, 45, 14)
  field('Firma', follow?.signature, 412, 634, 159, 38, 14)

  band('C', 'Análisis de respuesta y distribución', 'Completa el equipo de obra', 649)
  box(24, 666, 547, 43)
  label('C.1   EVALUACIÓN', 30, 679)
  outcomes.forEach((s, i) => check([113, 167, 234][i], 672, s, s === follow?.outcome))
  check(347, 672, 'Genera nueva RDI', !!follow?.newRdi)
  check(455, 672, 'Modifica la obra', !!follow?.modifies)
  field('Responsable', follow?.reviewer, 24, 685, 200, 62, 22)
  field('Fecha', dateOnly(follow?.reviewDate), 224, 685, 111, 37, 22)
  field('Revisión', follow?.review, 335, 685, 236, 45, 22)
  box(24, 709, 547, 94)
  label('C.2   DISTRIBUCIÓN', 30, 721)
  label('Nombre', 149, 721)
  label('Fecha', 321, 721)
  label('Firma', 448, 721)
  const recipients = follow?.distribution ?? []
  for (const x of [47, 293, 374]) rule(x, 727, 0, 76)
  for (let i = 0; i < 4; i++) {
    const y = 727 + i * 19
    rule(24, y, 547)
    label(String(i + 1), 33, y + 12)
    const d = recipients[i]
    if (!d) continue
    block('Destinatario ' + (i + 1), d.name, 53, y, 234, 19, 8.5)
    block('Fecha', dateOnly(d.date), 300, y, 67, 19, 8.5)
    block('Firma de ' + d.name, d.signature, 380, y, 184, 19, 8.5)
  }
  if (recipients.length > 4) {
    extras.push({
      heading: 'C.2   Distribución (continuación)',
      value: recipients
        .slice(4)
        .map((d, i) => i + 5 + '. ' + [d.name, dateOnly(d.date), d.signature].filter(Boolean).join(' · '))
        .join('\n'),
    })
  }
  // Long fields remain complete in the annex. Never emit a truncated question.
  let y = end
  for (const { heading, value } of extras) {
    if (y + 40 > end) {
      newPage('CONTINUACIÓN DEL FORMULARIO')
      y = 137
    }
    for (const line of wrapBold(heading, 10, width - 10)) {
      if (y + 20 > end) {
        newPage('CONTINUACIÓN DEL FORMULARIO')
        y = 137
      }
      draw(line, left + 4, y, 10, bold, teal)
      y += 15
    }
    for (const line of wrap(value, 10, width - 10)) {
      if (y + 13 > end) {
        newPage('CONTINUACIÓN DEL FORMULARIO')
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
    box(24, 154, 547, 552)
    picture(s, image, 30, 160, 535, 540)
    label('LECTURA DEL DETALLE', 30, 727)
    block('Detalle del plano', s.value || s.note, 30, 732, 530, 60, 10, bold)
  }
  const pages = pdf.getPages()
  page = cover
  draw(String(pages.length - 1), 548, 450, 9, bold)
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
