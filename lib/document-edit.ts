import type { Doc } from './types'

// Detectar cambios de cualquier revisión antes de renombrar la serie o cambiar su vigencia.
export function seriesState(docs: Doc[], code: string) {
  return JSON.stringify(
    docs
      .filter((d) => d.code === code)
      .map((d) => [d.id, d.code, d.rev, d.title, d.type, d.discipline, d.current, d.pages]),
  )
}
