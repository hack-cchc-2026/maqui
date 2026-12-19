import type { Source } from './types'

// Older findings may include a transcript and a generated row for each reading.
// Keep the investigation intact. Only project the technical narrative into A.4.
export function rdiDescription(summary: string, observation: string, sources: Source[]) {
  const readings = new Set(
    sources
      .filter((s) => s.kind === 'used' && s.value)
      .map((s) => s.code + ' pág. ' + s.page + ' — ' + s.value),
  )
  const normalize = (s: string) =>
    s
      .trim()
      .replace(/\s+/gu, ' ')
      .replace(/[.!]+$/, '')
      .toLowerCase()
  const raw = normalize(observation)
  if (raw && normalize(summary) === raw) return ''
  return summary
    .replace(/Según el relato de terreno,\s*«[^»]*»\.?/giu, '')
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line && !readings.has(line) && normalize(line) !== raw)
    .map((line) =>
      line
        .replace(
          /^(?:la observación|el relato|el profesional)(?: de terreno)? (?:informa|indica|señala|reporta|describe) /iu,
          'Se informó ',
        )
        .replace(
          /^Se informó (un(?:a)? (?:diferencia|discrepancia|inconsistencia|conflicto|contradicción|divergencia|desfase)(?=\s|[.,]|$))/iu,
          'Se observó $1',
        ),
    )
    .join('\n')
}
