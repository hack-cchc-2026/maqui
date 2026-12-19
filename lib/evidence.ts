import type { Source } from './types'

// Una limitación de lectura debe quedar visible aunque el modelo la agrupe
// entre las consultas. No se modifica la fuente original ni se agregan hechos.
export function evidenceGroups(sources: Source[]) {
  const discarded: Source[] = [],
    ignored: Source[] = [],
    used: Source[] = []
  for (const source of sources) {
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
