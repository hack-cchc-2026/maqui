import fontkit from '@pdf-lib/fontkit'
import { PDFDocument, rgb, type PDFPage, type PDFFont } from 'pdf-lib'
import { roles, type Site, type Rdi } from '../lib/types'
import { pdfFonts } from './pdf-samples'

const ink = rgb(0.066, 0.176, 0.263),
  teal = rgb(0, 0.41, 0.38),
  dim = rgb(0.25, 0.34, 0.41)
const wash = rgb(0.93, 0.97, 0.96),
  grey = rgb(0.8, 0.85, 0.87),
  white = rgb(1, 1, 1)
const left = 38,
  width = 519,
  end = 782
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

export async function renderRdi(rdi: Rdi, site: Site, annex = false): Promise<Uint8Array> {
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
  let page: PDFPage
  let y = 0
  function draw(value: string, x: number, at: number, size: number, font = regular, color = ink) {
    page.drawText(value, { x, y: 842 - at, size, font, color })
  }
  function box(at: number, height: number, color = wash, x = left, w = width) {
    page.drawRectangle({ x, y: 842 - at - height, width: w, height, color })
  }
  function start() {
    page = pdf.addPage([595, 842])
    box(0, 75, ink, 0, 595)
    box(0, 75, teal, 0, 7)
    draw('RDI Facil', left, 28, 12, bold, rgb(0.55, 0.9, 0.81))
    draw('Requerimiento de Información', left, 55, 20, bold, white)
    draw(folio, 557 - bold.widthOfTextAtSize(folio, 20), 39, 20, bold, white)
    const meta = 'Versión ' + version + '   /   ' + (issuedAt ? date(issuedAt) : 'Sin emitir')
    draw(meta, 557 - regular.widthOfTextAtSize(meta, 10), 57, 10, regular, white)
    y = 98
    for (const name of wrapBold(site.name, 11, width)) {
      draw(name, left, y, 11, bold, teal)
      y += 14
    }
    y += 7
  }
  function reserve(points: number) {
    if (y + points > end) start()
  }
  function label(value: string) {
    draw(value, left, y, 9, bold, teal)
    y += 16
  }
  function paragraph(title: string, value: string) {
    const lines = wrap(value, 11, width)
    reserve(16 + Math.min(lines.length, 3) * 15)
    label(title)
    for (const line of lines) {
      reserve(15)
      draw(line, left, y, 11)
      y += 15
    }
    y += 13
  }
  function row(name: string, value: string) {
    const lines = wrap(value || 'Por precisar', 10.5, width - 105)
    reserve(Math.min(3, lines.length) * 14)
    draw(name, left, y, 10, bold, dim)
    for (const line of lines) {
      reserve(14)
      draw(line, left + 105, y, 10.5)
      y += 14
    }
    y += 3
  }

  start()
  for (const line of wrapBold(c.subject || 'Asunto por definir', 19, width)) {
    reserve(24)
    draw(line, left, y, 19, bold)
    y += 24
  }
  y += 4
  reserve(70)
  if (annex) row('Autor', rdi.author.name)
  row('Elemento', c.element)
  row('Ubicación', c.location)
  row('Especialidades', c.disciplines)
  box(y, 0.8, grey)
  y += 20
  paragraph('OBSERVACIÓN DEL PROFESIONAL', c.text || 'Sin observación.')
  if (c.background) paragraph('ANTECEDENTES DE LA CONSULTA', c.background)

  const question = wrapBold(c.question || 'Pregunta pendiente de redacción.', 12, width - 32)
  let offset = 0
  while (offset < question.length) {
    reserve(37 + Math.min(3, question.length - offset) * 16)
    const part = question.slice(offset, offset + Math.floor((end - y - 37) / 16))
    const height = 37 + part.length * 16
    box(y - 8, height)
    box(y - 8, height, teal, left, 3)
    draw(
      offset === 0 ? 'CONSULTA FORMAL' : 'CONSULTA FORMAL   /   CONTINUACIÓN',
      left + 16,
      y + 10,
      9,
      bold,
      teal,
    )
    part.forEach((line, i) => draw(line, left + 16, y + 29 + i * 16, 12, bold))
    offset += part.length
    y += height + 14
  }

  if (c.pending) paragraph('DATOS PENDIENTES', c.pending)
  const sources = c.sources.filter((s) => s.kind === 'used')
  reserve(55)
  label('RESPALDOS DOCUMENTALES')
  if (!sources.length) {
    draw('Sin fuentes verificadas.', left, y, 10, regular, dim)
    y += 14
  }
  for (const s of sources) {
    const reference = s.code + '   /   Rev. ' + s.rev + '   /   Pág. ' + s.page
    const title = wrapBold(reference + (s.value ? '   ·   ' + s.value : ''), 10.5, width)
    const detail = wrap(
      s.criterion && !s.note.includes(s.criterion) ? s.criterion + ' · ' + s.note : s.note,
      10,
      width,
    )
    reserve(Math.min(title.length + detail.length, 4) * 13)
    for (const line of title) {
      reserve(13)
      draw(line, left, y, 10.5, bold)
      y += 13
    }
    for (const line of detail) {
      reserve(13)
      draw(line, left, y, 10, regular, dim)
      y += 13
    }
    y += 8
  }
  y += 10
  reserve(36 + Math.min(4, rdi.signatures.length) * 23)
  label('APROBACIONES INTERNAS')
  if (!rdi.signatures.length) draw('Sin firmas registradas.', left, y, 10, regular, dim)
  for (const sign of rdi.signatures) {
    const names = wrapBold(sign.by.name, 10, 154)
    reserve(10 + names.length * 13)
    box(y - 10, 0.65, grey)
    y += 5
    draw(roles[sign.by.role], left + 165, y, 10)
    draw('v' + sign.version, left + 348, y, 10, bold, teal)
    draw(date(sign.at), left + 401, y, 10)
    for (const name of names) {
      reserve(13)
      draw(name, left, y, 10, bold)
      y += 13
    }
    y += 5
  }

  const pages = pdf.getPages()
  pages.forEach((current, index) => {
    page = current
    box(792, 0.7, grey)
    const note =
      process.env.RDIF_TEST_FIXTURES === '1' ? 'Ensayo con datos ficticios' : 'Aprobaciones internas'
    draw(note + '   /   Horas de Santiago de Chile', left, 812, 9, regular, dim)
    draw('Pág. ' + (index + 1) + ' de ' + pages.length, 489, 812, 9, bold, dim)
  })
  return pdf.save()
}
