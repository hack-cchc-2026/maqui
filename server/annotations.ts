import { createCanvas, loadImage } from '@napi-rs/canvas'
import { z } from 'zod'
import { paintAnnotations } from '../lib/annotations'
import { validRect } from '../lib/evidence'
import type { Annotation, Rect } from '../lib/types'
import type { Label } from './regions'
import { fold } from './topics'

export const annotationInput = z.object({
  pageKey: z.string(),
  marcas: z
    .array(
      z.object({
        tipo: z.enum(['discrepancia', 'confirmar', 'referencia']),
        rotulo: z
          .number()
          .int()
          .nullable()
          .describe('Número de rotulosAnotables. Usa null solo para una zona gráfica sin rótulo.'),
        zona: z
          .object({ x: z.number(), y: z.number(), ancho: z.number(), alto: z.number() })
          .nullable()
          .describe(
            'Rectángulo relativo a la ampliación desde arriba izquierda, 0 a 1. Null si usas rotulo.',
          ),
        texto: z
          .string()
          .max(80)
          .describe('Descripción breve y localizada de lo visible, sin afirmar soluciones.'),
      }),
    )
    .min(1)
    .max(6),
})
export type Anchor = { id: number; text: string; rect: Rect; layered?: true }
export type Proposed = Omit<Annotation, 'badge'>

// Never collapse equal labels at different positions. Combine a short
// callout and its aligned value below it only to frame them together.
export function annotationAnchors(rows: Label[], [x, y, w, h]: Rect, query: string) {
  // Bound pairwise layout work on dense vector drawings.
  if (rows.length > 800) return []
  const candidates: Anchor[] = []
  const grouped = new Set<Label>()
  const wanted = new Set(fold(query).match(/[a-z]{3,}|\bwc\b|\d+/g))
  for (const row of rows) {
    if (grouped.has(row) || !row.w || !row.h || row.text.length > 72 || row.sideways || row.vertical) continue
    const text = fold(row.text)
    if (!/\d/.test(text) && !text.match(/[a-z]+/g)?.some((t) => wanted.has(t))) continue
    // A PDF edit can leave a hidden label under a white patch. Two short
    // labels at almost the same baseline represent a single area to inspect.
    // Drawing order alone cannot establish which text remains visible.
    const neighbors = rows.filter(
      (other) =>
        other !== row &&
        !grouped.has(other) &&
        !other.sideways &&
        !other.vertical &&
        !!other.w &&
        !!other.h &&
        other.text.length <= 72 &&
        Math.abs(other.y - row.y) < 0.92 * Math.max(other.h, row.h!) &&
        Math.abs(other.x - row.x) < 0.28 * Math.min(other.w, row.w!) &&
        Math.min(other.w, row.w!) > 0.55 * Math.max(other.w, row.w!),
    )
    const cluster = [row, ...neighbors]
    const layered = neighbors.some((other) => fold(other.text) !== text)
    const baseline = Math.max(...cluster.map((r) => r.y))
    const extra =
      !/\d/.test(text) && row.text.length < 32
        ? rows.filter(
            (other) =>
              !other.sideways &&
              !other.vertical &&
              !!other.w &&
              Math.abs(other.x - row.x) < Math.min(w * 0.05, row.w! * 0.48) &&
              other.y > baseline &&
              other.y - baseline < row.h! * 2.25 &&
              /^[øφ⌀]?\s*\d+([.,]\d+)?\s*(?:mm|cm|m)\b/i.test(other.text),
          )
        : []
    const below = extra.length === 1 ? extra[0] : undefined
    const lines = below ? [...cluster, below] : cluster
    const left = (Math.min(...lines.map((r) => r.x)) - x) / w - 0.009
    const right = (Math.max(...lines.map((r) => r.x + r.w!)) - x) / w + 0.009
    const top = (Math.min(...lines.map((r) => r.y - 1.1 * r.h!)) - y) / h - 0.012
    const bottom = ((below?.y ?? baseline) + 0.32 * row.h - y) / h + 0.005
    const rect: Rect = [left, top, right - left, bottom - top]
    if (!validRect(rect) || rect[2] > 0.8 || rect[3] > 0.45) continue
    for (const item of cluster) grouped.add(item)
    candidates.push({
      id: 0,
      rect,
      ...(layered ? { layered: true as const } : {}),
      text: (layered ? 'Textos superpuestos, leer imagen' : row.text) + (below ? ' · ' + below.text : ''),
    })
  }
  return candidates
    .sort((a, b) => a.rect[1] - b.rect[1] || a.rect[0] - b.rect[0])
    .slice(0, 48)
    .map((a, i) => ({ ...a, id: i + 1 }))
}

export function proposals(
  anchors: Anchor[],
  marks: z.infer<typeof annotationInput>['marcas'],
): Proposed[] | undefined {
  if (!marks.length || marks.length > 6) return
  const items: Proposed[] = []
  for (const { tipo, rotulo, zona, texto } of marks) {
    if ((rotulo === null) === (zona === null)) return
    const rect: Rect | undefined = zona
      ? [zona.x, zona.y, zona.ancho, zona.alto]
      : anchors.find((a) => a.id === rotulo)?.rect
    const label = texto.trim().replace(/\s+/g, ' ')
    if (
      !rect ||
      !validRect(rect) ||
      rect[2] * rect[3] > 0.32 ||
      !label ||
      /[\p{Cc}\p{Cf}]|p\d+_[a-f\d]{8,}/iu.test(label)
    )
      return
    const [x, y, w, h] = rect
    for (const other of items) {
      const [a, b, c, d] = other.rect
      const overlap =
        Math.max(0, Math.min(x + w, a + c) - Math.max(x, a)) *
        Math.max(0, Math.min(y + h, b + d) - Math.max(y, b))
      if (overlap > 0.5 * Math.min(w * h, c * d)) return
    }
    items.push({ kind: tipo, rect, label })
  }
  return items
}

// Choose an uncluttered position for each number, avoiding the other
// findings. The reviewer inspects the resulting overlay before publication.
export async function annotatedImage(png: string, marks: Proposed[] | Annotation[]) {
  const image = await loadImage(Buffer.from(png.split(',')[1], 'base64'))
  const { width: w, height: h } = image
  const ctx = createCanvas(w, h).getContext('2d')
  ctx.drawImage(image, 0, 0)
  const items: Annotation[] = []
  const r = Math.min(w, h) * 0.027
  const pixels = ctx.getImageData(0, 0, w, h).data
  for (const mark of marks) {
    if ('badge' in mark) {
      items.push(mark)
      continue
    }
    const [x, y, width, height] = mark.rect
    let best = Infinity
    let badge: Annotation['badge'] | undefined
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, -1],
      [0, 1],
      [1, -1],
      [-1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      const bx = (x + (width * (1 + dx)) / 2) * w + dx * r * 2.65
      const by = (y + (height * (1 + dy)) / 2) * h + dy * r * 2.65
      if (Math.min(bx, by, w - bx, h - by) < 1.15 * r) continue
      if (items.some((a) => Math.hypot(a.badge[0] * w - bx, a.badge[1] * h - by) < 2.4 * r)) continue
      if (
        marks.some(
          ({ rect: [l, t, rw, rh] }) =>
            bx > l * w - r * 1.15 &&
            bx < (l + rw) * w + r * 1.15 &&
            by > t * h - r * 1.15 &&
            by < (t + rh) * h + r * 1.15,
        )
      )
        continue
      let score = dx * dy === 0 ? 0 : 10
      for (let j = -10; j <= 10; j++)
        for (let k = -10; k <= 10; k++) {
          const offset = 4 * (Math.floor(by + (j * r) / 10) * w + Math.floor(bx + (k * r) / 10))
          if (pixels[offset] + pixels[offset + 1] + pixels[offset + 2] < 720) score++
        }
      if (score < best) {
        best = score
        badge = [bx / w, by / h]
      }
    }
    if (!badge) return
    items.push({ ...mark, badge })
  }
  paintAnnotations(ctx as unknown as CanvasRenderingContext2D, w, h, items)
  return { items, image: ctx.canvas.toDataURL('image/png') }
}
