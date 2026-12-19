import type { Rect } from './types'

export const viewHeader = 'X-RDIF-View'
export type Raster = { image: string; detail?: string; numPages: 1 }

export function requestView(page: number, rect?: Rect, full = false) {
  return { [viewHeader]: JSON.stringify({ page, rect, full }) }
}
