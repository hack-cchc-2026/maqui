import { requestView } from '../lib/raster'
import type { Rect } from '../lib/types'

// Only the authenticated document endpoint supports the optional preview.
// The same request returns the original PDF on a miss or an older server.
export async function requestPage(url: string, signal: AbortSignal, page: number, rect?: Rect, full = false) {
  const useRaster = url.startsWith('/api/file?doc=') && (!full || !!rect)
  return fetch(url, {
    cache: 'no-store',
    signal,
    headers: useRaster ? requestView(page, rect, full) : undefined,
  })
}

export async function paintRaster(canvas: HTMLCanvasElement, src: string, signal: AbortSignal) {
  const img = new Image()
  img.src = src
  await img.decode()
  if (signal.aborted) return
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const context = canvas.getContext('2d')
  if (!context) throw Error('No se pudo dibujar la vista.')
  context.drawImage(img, 0, 0)
}
