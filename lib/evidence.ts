import type { Rect, Source } from './types'

// Una limitación de lectura debe quedar visible aunque el modelo la agrupe
// entre las consultas. No se modifica la fuente original ni se agregan hechos.
export function evidenceGroups(sources: Source[]) {
  const discarded: Source[] = [],
    ignored: Source[] = [],
    used: Source[] = []
  for (const source of sources) {
    if (source.precedence) continue
    if (source.kind === 'used') used.push(source)
    else if (
      source.kind === 'discarded' ||
      /ilegible|borros|difumin|desenfoc|no (?:es |se (?:pudo |puede )?)?(?:distingu|legible|leer|lee|verific|aprecia|identific)|lectura (?:incierta|imposible|no fiable)|descartad|sin (?:una )?lectura|no permite (?:leer|verificar|corroborar)/i.test(
        source.note,
      )
    ) {
      discarded.push({ ...source, kind: 'discarded' })
    } else ignored.push(source)
  }
  return { discarded, ignored, used }
}

export function validRect([x, y, w, h]: Rect) {
  return (
    [x, y, w, h].every(Number.isFinite) &&
    x >= 0 &&
    y >= 0 &&
    w >= 0.005 &&
    h >= 0.005 &&
    x + w <= 1 + 1e-8 &&
    y + h <= 1 + 1e-8
  )
}

// Only project the manual framing for display and export. The original
// reading, region and relative callouts remain available for audit.
export function framedSource(source: Source): Source {
  return source.manualRect
    ? { ...source, rect: source.manualRect, attached: true, marks: undefined, annotations: undefined }
    : source
}
