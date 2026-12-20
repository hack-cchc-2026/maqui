import type { Annotation } from './types'

export const legend = {
  discrepancia: { color: '#bc2537', name: 'Discrepancia' },
  confirmar: { color: '#b45309', name: 'Por confirmar' },
  referencia: { color: '#1256b5', name: 'Referencia' },
} as const

// Coordinates are relative to the original, untrimmed crop, including when
// the viewer places the transparent overlay back onto the full sheet.
export function paintAnnotations(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  items: Annotation[],
) {
  const unit = Math.min(width, height)
  const r = unit * 0.027
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = 'bold ' + r * 1.26 + 'px sans-serif'
  for (const [i, item] of items.entries()) {
    const [x, y, w, h] = item.rect
    const [u, v] = item.badge
    const bx = u * width,
      by = v * height
    const tx = Math.max(x, Math.min(u, x + w)) * width,
      ty = Math.max(y, Math.min(v, y + h)) * height
    const a = Math.atan2(ty - by, tx - bx)
    const color = legend[item.kind].color
    // A narrow white backing preserves contrast over dense drawings.
    for (const halo of [true, false]) {
      ctx.strokeStyle = halo ? 'white' : color
      ctx.lineWidth = r * (halo ? 0.24 : 0.136)
      if (item.kind !== 'referencia') {
        ctx.beginPath()
        ctx.roundRect(
          x * width,
          y * height,
          w * width,
          h * height,
          Math.min(r * 0.26, w * width * 0.25, h * height * 0.25),
        )
        ctx.stroke()
      }
      ctx.strokeStyle = halo ? 'white' : legend.referencia.color
      ctx.beginPath()
      ctx.moveTo(bx, by)
      ctx.lineTo(tx, ty)
      for (const delta of [-0.52, 0.52]) {
        ctx.moveTo(tx, ty)
        ctx.lineTo(tx - r * 0.55 * Math.cos(a + delta), ty - r * 0.55 * Math.sin(a + delta))
      }
      ctx.stroke()
    }
    ctx.beginPath()
    ctx.arc(bx, by, r, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
    ctx.strokeStyle = 'white'
    ctx.lineWidth = 0.1 * r
    ctx.stroke()
    ctx.fillStyle = 'white'
    ctx.fillText(String(i + 1), bx, by + r * 0.05)
  }
  ctx.restore()
}
