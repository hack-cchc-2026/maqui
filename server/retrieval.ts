import { rerank } from './semantic'
import type { Doc, Investigation } from '../lib/types'
import { indexPdf, searchPages } from './document-index'
import { readDocument } from './research'
import { fold } from './topics'

export function retrieval(input: Investigation, docs: Map<string, Doc>, signal: AbortSignal) {
  const cache = new Map<string, ReturnType<typeof indexPdf>>()
  async function indexed(key: string) {
    const doc = docs.get(key)
    if (!doc || signal.aborted) return []
    if (!cache.has(key))
      cache.set(
        key,
        readDocument(input, doc)
          .then(indexPdf)
          .catch(() => []),
      )
    return cache.get(key)!
  }
  async function search(keys: string[], query: string, limit: number) {
    const output = []
    for (let i = 0; i < keys.length && !signal.aborted; i += 3) {
      const batch = await Promise.all(
        keys.slice(i, i + 3).map(async (document) => {
          const doc = docs.get(document)!
          const pages = await indexed(document)
          return searchPages(pages, query, limit).map((hit) => ({
            ...hit,
            document,
            code: doc.code,
            rev: doc.rev,
          }))
        }),
      )
      output.push(...batch.flat())
    }
    return (
      await rerank(
        output.sort((a, b) => b.score - a.score),
        query,
        signal,
      )
    ).slice(0, limit)
  }
  return { indexed, search }
}

export function sameProperty(left: string, right: string) {
  // Only normalize notation, never infer a missing unit or a material equivalence.
  const normalize = (v: string) =>
    fold(v)
      .replace(/(\d),(?=\d)/g, '$1.')
      .replace(/\b(g)\s*-\s*(?=\d)/g, '$1')
      .replace(/[×✕]/g, 'x')
      .replace(/\s+/g, '')
      .replace(/(\d)\.0+(?=x|mm|cm|m|$)/g, '$1')
  return normalize(left) === normalize(right)
}

export function requiresContrast(text: string) {
  return (
    /\b(?:e\.?\s*e\.?\s*t\.?\s*t|especificaci(?:on|ones)|partida)\b/.test(fold(text)) &&
    /\b(?:plano[s]?|cuadro|detalle|lamina[s]?|escantillon|estructura[s]?|arquitectura)\b/.test(fold(text))
  )
}

// Reject a contradictory status, never manufacture a finding from prose.
export function unresolvedConflict(summary: string, pending: string) {
  const text = fold(summary)
    .replace(/\bno (?:se )?requiere (?:definir|aclarar|definicion|confirmar)\b/g, '')
    .replace(
      /\b(?:no (?:hay|existe|se (?:identifican?|identifico|observan?|observo|detectan?|detecto|advierten?|advierte|aprecia|verifica))|sin) (?:una |ninguna )?(?:diferencias?|discrepancias?|contradicciones?|contradiccion|conflictos?)\b/g,
      '',
    )
  return (
    /\b(?:no coinciden?|difieren|difiere|existe (?:una )?(?:diferencia|discrepancia|contradiccion)|(?:presentan|muestran|hay) (?:una )?(?:discrepancia|diferencia)|(?:se requiere|requiere|queda pendiente|falta) (?:definir|aclarar|definicion|confirmar)|(?:diferencia|discrepancia) documental|(?:medidas|dimensiones) (?:cruzadas|intercambiadas))\b/.test(
      text,
    ) || /[¿?]/.test(pending)
  )
}

// Check decimal dimensions against used evidence, excluding section numbers,
// sheet codes and observations explicitly supplied by the professional.
export function unsupportedDimensions(summary: string, evidence: string[], observation: string) {
  function values(input: string) {
    return Array.from(
      fold(input)
        .replace(/\b\d+(?:\.\d+){2,}\b/g, ' ')
        .replace(/(?:partida|seccion|numeral|§)\s*\d+\.\d+/g, ' ')
        .matchAll(/(?<![\d.])\d{1,5}[.,]\d{1,3}(?![\d.])/g),
      (m) => Number(m[0].replace(',', '.')),
    )
  }
  const seen = new Set([...evidence, observation].flatMap(values))
  return [...new Set(values(summary).filter((v) => !seen.has(v) && !Number.isInteger(v)))]
}

export function matchingScalar(left: string, right: string) {
  const scalar = (s: string) => Array.from(fold(s).matchAll(/\d+(?:[.,]\d+)?\s*(?:mm|cm|m)\b/g), (x) => x[0])
  const a = scalar(left),
    b = scalar(right)
  return a.length === 1 && b.length === 1 && sameProperty(a[0], b[0])
}
