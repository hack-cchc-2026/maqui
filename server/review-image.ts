import { createCanvas, loadImage } from '@napi-rs/canvas'

// Only called with the in-memory PNGs produced by inspectPdf. A smaller review
// copy must keep every mark, including a single faint pixel at a page edge.
// Never resize, threshold, or derive attachment coordinates from this copy.
const prefix = 'data:image/png;base64,'
const padding = 16
const minSide = 512

export async function reviewImage(original: string) {
  if (!original.startsWith(prefix)) return original
  try {
    const png = Buffer.from(original.slice(prefix.length), 'base64')
    if (png.length < 24 || png.readBigUInt64BE(0) !== 0x89504e470d0a1a0an) return original
    const w = png.readUInt32BE(16),
      h = png.readUInt32BE(20)
    if (Math.min(w, h) < minSide || Math.max(w, h) > 1801) return original
    const image = await loadImage(png)
    if (image.width !== w || image.height !== h) return original
    const ctx = createCanvas(w, h).getContext('2d')
    ctx.drawImage(image, 0, 0)
    const { data } = ctx.getImageData(0, 0, w, h)
    let left = w,
      top = h,
      right = -1,
      bottom = -1
    for (let y = 0, k = 0; y < h; y++) {
      for (let x = 0; x < w; x++, k += 4) {
        if (data[k + 3] !== 255) return original
        if (data[k] === 255 && data[k + 1] === 255 && data[k + 2] === 255) continue
        if (x < left) left = x
        if (x > right) right = x
        if (y < top) top = y
        bottom = y
      }
    }
    if (right < 0) return original
    left = Math.max(0, left - padding)
    top = Math.max(0, top - padding)
    const width = Math.min(w, right + 1 + padding) - left
    const height = Math.min(h, bottom + 1 + padding) - top
    // Avoid a second encode for small savings or a very narrow strip.
    if (
      Math.min(width, height) < minSide ||
      width * height > 0.88 * w * h ||
      Math.max(width, height) > 2.5 * Math.min(width, height)
    )
      return original
    const copy = createCanvas(width, height)
    copy.getContext('2d').putImageData(ctx.getImageData(left, top, width, height), 0, 0)
    const encoded = await copy.encode('png')
    return encoded.length <= png.length ? prefix + encoded.toString('base64') : original
  } catch {
    // This optional optimization must never remove a source on failure.
    return original
  }
}

// One cache per investigation. Serialize decodes so a batch of plans doesn't
// keep multiple uncompressed canvases alive. Never queue another PDF read.
export function reviewImages(signal: AbortSignal) {
  const copies = new Map<string, Promise<string>>()
  let tail = Promise.resolve()
  return (image: string) => {
    const known = copies.get(image)
    if (known) return known
    const job = tail.then(() => (signal.aborted ? image : reviewImage(image)))
    copies.set(image, job)
    tail = job.then(() => undefined)
    return job
  }
}
