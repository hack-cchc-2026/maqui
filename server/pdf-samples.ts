import fontkit, { type Font } from '@pdf-lib/fontkit'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  PDFDocument,
  type PDFPage,
  type PDFFont,
  rgb,
  type RGB,
  pushGraphicsState,
  popGraphicsState,
  concatTransformationMatrix,
} from 'pdf-lib'
import type { Doc, Rect, Sample } from '../lib/types'

type Reading = {
  code: string
  rev: string
  page: number
  rect?: Rect
  value?: string
  kind: 'opening' | 'frame' | 'blurred' | 'finish'
}
type Entry = { doc: Doc; reading?: Reading }

const ink = rgb(0.066, 0.176, 0.263),
  teal = rgb(0, 0.42, 0.4),
  light = rgb(0.94, 0.965, 0.97)
const grey = rgb(0.28, 0.39, 0.46),
  white = rgb(1, 1, 1),
  line = rgb(0.72, 0.79, 0.82)
const stamp = new Date('2026-12-18T12:00:00.000Z')
const coords = (x: number, y: number, w: number, h: number): Rect => [x / 900, y / 640, w / 900, h / 640]
const location = 'Torre B   /   Piso 3   /   Depto. 304   /   Baño'
const criterion = 'Ancho libre horizontal del vano en obra gruesa entre caras interiores'
const all: Entry[] = []

function register(
  code: string,
  rev: string,
  title: string,
  type: string,
  discipline: string,
  pages: number,
  data?: Omit<Reading, 'code' | 'rev'>,
) {
  const doc = {
    code,
    rev,
    title,
    type,
    discipline,
    pages,
    current: code !== 'A-103' || rev === '04',
    id: code.toLowerCase() + '-' + rev,
  }
  all.push({ doc, reading: data && { code, rev, ...data } })
}

for (const [code, rev, value] of [
  ['A-103', '04', '1.200 mm'],
  ['E-203', '02', '1.000 mm'],
  ['A-103', '03', '1.100 mm'],
  ['A-103', '05', '1.000 mm'],
]) {
  const structural = code === 'E-203'
  register(
    code,
    rev,
    structural ? 'Detalle estructural del vano V-01' : 'Planta de vanos · V-01',
    'Plano',
    structural ? 'Estructuras' : 'Arquitectura',
    1,
    { kind: 'opening', value, page: 1, rect: coords(246, 228, 408, 94) },
  )
}
register('A-107', '01', 'Copia de detalle · V-01', 'Plano', 'Arquitectura', 2, {
  kind: 'blurred',
  page: 2,
  rect: coords(246, 228, 408, 94),
})
register('EETT', '02', 'Especificaciones de terminaciones', 'EETT', 'Terminaciones', 2, {
  kind: 'finish',
  page: 2,
  rect: coords(55, 300, 790, 52),
  value: 'Porcelanato gris',
})
register('D-108', '01', 'Detalle del marco · V-01', 'Plano', 'Carpintería', 1, {
  kind: 'frame',
  page: 1,
  rect: coords(278, 228, 344, 94),
  value: '950 mm',
})
register('REF-01', '01', 'Registro de inconsistencias', 'Referencia', 'General', 1)
register('S-402', '01', 'Red de riego exterior', 'Plano', 'Sanitaria', 1)

const faces = ['Regular', 'Bold'].map((weight) =>
  join(process.cwd(), 'node_modules', 'pdfjs-dist', 'standard_fonts', 'LiberationSans-' + weight + '.ttf'),
)
export function pdfFonts() {
  return Promise.all(faces.map((file) => readFile(file)))
}

// Los textos de los planos son contornos vectoriales. La lectura de estas
// páginas exige mirar el gráfico, incluso si se extrae la capa de texto.
function sheet(page: PDFPage, fonts: (PDFFont | Font)[], doc: Doc, n: number) {
  function box(x: number, y: number, w: number, h: number, color: RGB, borderColor?: RGB, borderWidth = 1) {
    page.drawRectangle({ x, y: 640 - y - h, width: w, height: h, color, borderColor, borderWidth })
  }
  function rule(
    x: number,
    y: number,
    ex: number,
    ey: number,
    color = line,
    thickness = 1,
    dashArray?: number[],
  ) {
    page.drawLine({ start: { x, y: 640 - y }, end: { x: ex, y: 640 - ey }, color, thickness, dashArray })
  }
  function text(
    value: string,
    x: number,
    y: number,
    size: number,
    bold = false,
    color = ink,
    center = false,
  ) {
    const font = fonts[bold ? 1 : 0]
    if ('widthOfTextAtSize' in font) {
      page.drawText(value, {
        x: center ? x - font.widthOfTextAtSize(value, size) / 2 : x,
        y: 640 - y,
        size,
        font,
        color,
      })
      return
    }
    const scale = size / font.unitsPerEm
    const { glyphs, positions } = font.layout(value)
    if (center) x -= (scale * positions.reduce((w, p) => w + p.xAdvance, 0)) / 2
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(1, 0, 0, -1, 0, 640))
    glyphs.forEach((glyph, index) => {
      const p = positions[index]
      const path = glyph.path.toSVG()
      if (path) page.drawSvgPath(path, { x: x + scale * p.xOffset, y: y - scale * p.yOffset, scale, color })
      x += scale * p.xAdvance
    })
    page.pushOperators(popGraphicsState())
  }
  box(20, 20, 860, 600, white, line, 1.2)
  box(20, 20, 6, 82, teal)
  text(doc.discipline.toUpperCase(), 46, 49, 13, true, teal)
  text(doc.title, 46, 83, 27, true)
  box(694, 20, 186, 82, ink)
  text(doc.code, 787, 60, 30, true, white, true)
  text('REVISIÓN   ' + doc.rev, 787, 84, 13, true, white, true)
  rule(20, 102, 880, 102, ink, 1.2)
  rule(20, 565, 880, 565, ink, 1.2)
  text(doc.type === 'Referencia' ? 'BIBLIOTECA DE ENSAYO' : 'EDIFICIO LOS ROBLES', 42, 599, 15, true)
  text('RDI Facil    /    Datos ficticios', 450, 599, 14, false, grey, true)
  text('PÁG. ' + n + '   /   ' + doc.pages, 815, 599, 13, true, ink, true)
  return { box, rule, text }
}

function drawPlan(page: PDFPage, fonts: Font[], doc: Doc, n: number, reading: Reading) {
  const { box, text, rule } = sheet(page, fonts, doc, n)
  const frame = reading.kind === 'frame',
    blurred = reading.kind === 'blurred'
  const width = frame
    ? 285
    : blurred
      ? 320
      : reading.value === '1.200 mm'
        ? 360
        : reading.value === '1.100 mm'
          ? 330
          : 300
  const left = 450 - width / 2,
    right = 450 + width / 2
  text(location, 45, 136, 17, true)
  text('PLANTA   /   SIN ESCALA', 666, 136, 15, true, grey)
  for (const [x, axis] of [
    [167, 'B'],
    [733, 'C'],
  ] as const) {
    rule(x, 207, x, 465, grey, 1.2, [12, 6, 2, 6])
    page.drawCircle({ x, y: 640 - 185, size: 22, borderColor: ink, borderWidth: 1.7, color: white })
    text(axis, x, 192, 20, true, ink, true)
  }
  text('V-01', 450, 194, 26, true, ink, true)
  if (frame) {
    // Las puntas del marco se apoyan en sus caras exteriores, no en las jambas.
    box(left, 353, width, 47, light, ink, 2)
    box(left + 24, 353, width - 48, 47, white, ink, 2)
    rule(left + 24, 376, right - 24, 376, grey, 4)
    text('MARCO', 450, 444, 15, true, grey, true)
  } else {
    for (const [a, b] of [
      [85, left],
      [right, 815],
    ]) {
      box(a, 350, b - a, 67, light, ink, 2.5)
      for (let x = a - 67; x < b; x += 14) {
        rule(
          Math.max(a, x),
          417 - Math.max(0, a - x),
          Math.min(b, x + 67),
          350 + Math.max(0, x + 67 - b),
          grey,
          0.7,
        )
      }
    }
    rule(left + 1, 383, right - 1, 383, grey, 1, [8, 5])
    text('VANO', 450, 437, 15, true, grey, true)
  }
  // Flechas entre las mismas referencias físicas en ambas especialidades.
  for (const [x, direction] of [
    [left, 1],
    [right, -1],
  ]) {
    rule(x, 265, x, frame ? 353 : 350, teal, 1.6)
    page.drawSvgPath('M0 0 L' + direction * 18 + ' -6 L' + direction * 18 + ' 6 Z', {
      x,
      y: 640 - 297,
      color: teal,
    })
  }
  rule(left, 297, right, 297, teal, 2)
  if (!blurred) text(reading.value!, 450, 272, 34, true, teal, true)
  else {
    // Solo manchas, sin cifra oculta que pueda reaparecer al ampliar.
    for (let i = 0; i < 15; i++) {
      const x = 367 + i * 11 + (i % 3) * 1.5
      const y = 259 + Math.sin(i * 2) * 2
      for (let k = 1; k <= 6; k++)
        page.drawEllipse({
          x,
          y: 640 - y,
          xScale: 4 + k * 1.5,
          yScale: 7 + k * 2 + Math.sin(i) * 3,
          color: grey,
          opacity: 0.069,
        })
    }
  }
  box(44, 483, 812, 60, light)
  text(frame ? 'Ancho horizontal del marco entre caras exteriores' : criterion, 450, 519, 19, true, ink, true)
}

function drawTextPage(page: PDFPage, fonts: PDFFont[], doc: Doc, n: number) {
  const { box, text, rule } = sheet(page, fonts, doc, n)
  const finish = doc.code === 'EETT',
    general = doc.type === 'Referencia',
    irrigation = doc.code === 'S-402'
  if (finish && n === 2) {
    text('Cuadro de recintos', 56, 175, 29, true)
    text('Torre B   /   Piso 3   /   Depto. 304', 56, 215, 18, false, grey)
    const rows = [
      ['RECINTO', 'PISO', 'MURO'],
      ['Baño', 'Porcelanato gris', 'Cerámica blanca'],
      ['Cocina', 'Cerámica arena', 'Pintura satinada'],
      ['Dormitorio', 'Piso vinílico', 'Pintura mate'],
    ]
    rows.forEach((row, i) => {
      const y = 248 + i * 52
      box(56, y, 788, 52, i === 0 ? ink : i % 2 === 1 ? light : white)
      row.forEach((value, j) =>
        text(value, [75, 282, 595][j], y + 33, i === 0 ? 15 : 18, i === 0 || j === 0, i === 0 ? white : ink),
      )
    })
    rule(56, 456, 844, 456)
    text('Aplicación limitada a los recintos y a la unidad indicados.', 56, 511, 16, false, grey)
    return
  }
  if (irrigation) {
    text('Áreas verdes  /  Acceso poniente', 55, 172, 25, true)
    box(64, 204, 762, 278, light, line)
    rule(110, 343, 765, 343, teal, 3)
    for (const x of [200, 370, 540, 710]) {
      rule(x, 255, x, 435, teal, 2)
      for (const y of [255, 435])
        page.drawCircle({ x, y: 640 - y, size: 9, borderColor: teal, borderWidth: 2, color: white })
    }
    text('Esquema de distribución de riego  ·  Sin escala', 55, 521, 17, false, grey)
    return
  }
  const lines = finish
    ? [
        'Alcance de las partidas',
        'Las especificaciones de esta edición aplican a la torre B, piso 3.',
        'La tabla de la página siguiente identifica los revestimientos por recinto.',
      ]
    : general
      ? [
          'Guía interna del ejercicio',
          'Identificar el elemento, la ubicación y el criterio de lectura.',
          'Registrar el documento, la revisión y la página de cada antecedente.',
          'Describir la diferencia y solicitar una definición al responsable.',
          'Esta guía ficticia no prescribe una solución técnica.',
        ]
      : [
          'Índice del detalle',
          'Torre B, piso 3, departamento 304. Baño, ejes B y C.',
          'La segunda página contiene una copia del detalle V-01.',
        ]
  text(lines[0], 56, 191, 29, true)
  lines.slice(1).forEach((value, i) => {
    rule(56, 234 + i * 73, 841, 234 + i * 73)
    text('0' + (i + 1), 56, 279 + i * 73, 18, true, teal)
    text(value, 110, 279 + i * 73, 18, false)
  })
}

const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
async function generate() {
  const faces = await pdfFonts()
  const outlines = faces.map((font) => fontkit.create(font))
  const readings = new Map<string, Reading>()
  const docs: Sample[] = []
  for (const { doc, reading } of all) {
    const pdf = await PDFDocument.create({ updateMetadata: false })
    pdf.setTitle(doc.code + ' · Revisión ' + doc.rev + ' · ' + doc.title)
    pdf.setCreationDate(stamp)
    pdf.setModificationDate(stamp)
    pdf.setAuthor('RDI Facil · Demostración ficticia')
    pdf.registerFontkit(fontkit)
    let fonts: PDFFont[] | undefined
    for (let n = 1; n <= doc.pages; n++) {
      const page = pdf.addPage([900, 640])
      if (reading && reading.kind !== 'finish' && n === reading.page)
        drawPlan(page, outlines, doc, n, reading)
      else {
        fonts ??= await Promise.all(faces.map((face) => pdf.embedFont(face, { subset: true })))
        drawTextPage(page, fonts, doc, n)
      }
    }
    const bytes = await pdf.save()
    docs.push({ doc, bytes })
    if (reading) readings.set(hash(bytes), reading)
  }
  return { docs, readings }
}
let catalog: ReturnType<typeof generate> | undefined
function getCatalog() {
  catalog ??= generate().catch((error) => {
    catalog = undefined
    throw error
  })
  return catalog
}

export async function samples(): Promise<Sample[]> {
  return structuredClone((await getCatalog()).docs.filter(({ doc }) => doc.rev !== '05'))
}

export async function sampleReading(bytes: Uint8Array): Promise<Reading | undefined> {
  return structuredClone((await getCatalog()).readings.get(hash(bytes)))
}

export async function revision05() {
  return (await getCatalog()).docs.find(({ doc }) => doc.rev === '05')!.bytes.slice()
}
