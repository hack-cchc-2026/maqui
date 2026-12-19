import { answerCandidates, answerDocument, answerMatch, technicalTerms } from './technical-index'
import { displayRevision } from '../lib/revision'
import { rankDocuments } from './catalog'
import { createHash } from 'node:crypto'
import { rerank } from './semantic'
import type { Doc, Investigation, IndexedPage } from '../lib/types'
import { indexPdf, searchPages } from './document-index'
import { readDocument } from './research'
import { fold } from './topics'
import { asksForTitle, drawingBody, relevance } from './drawing'
export { matchingScalar, sameProperty } from './nominal'

// Reuse only lexical hits from the same authorized PDF contents. A fresh read is
// mandatory before opening any evidence. No tool keys or citations are cached.
const recent = new Map<string, ReturnType<typeof searchPages>>()
function lookup(pages: Parameters<typeof searchPages>[0], query: string, limit: number, fingerprint: string) {
  const key = createHash('sha256')
    .update(JSON.stringify([query, limit, fingerprint]))
    .digest('hex')
  const cached = recent.get(key)
  if (cached) return cached
  const hits = searchPages(pages, query, limit)
  if (recent.size >= 256) recent.delete(recent.keys().next().value!)
  recent.set(key, hits)
  return hits
}

export function decisive(hits: { score: number; matches: number }[]) {
  const [first, ...others] = hits
  return !!first && first.matches >= 2 && others.every((hit) => first.score >= hit.score * 1.2)
}

export function retrieval(input: Investigation, docs: Map<string, Doc>, signal: AbortSignal) {
  const cache = new Map<string, ReturnType<typeof indexPdf>>()
  // Batch the authorized lookup without caching a user's authorization or
  // retaining a database transaction while calling the model.
  const loading = new Map<string, Promise<void>>()
  async function warm(keys: string[]) {
    if (!input.loadIndex || signal.aborted) return
    const missing = [...new Set(keys)].filter((k) => docs.get(k)?.current && !loading.has(k))
    const load = input.loadIndex
    let chain = Promise.resolve()
    for (let i = 0; i < missing.length; i += 8) {
      const batch = missing.slice(i, i + 8)
      chain = chain.then(async () => {
        if (signal.aborted) return
        const stored = await load(batch.map((k) => docs.get(k)!.id))
        for (const k of batch) {
          const d = docs.get(k)!
          const pages = stored.get(d.id)
          if (pages?.length === d.pages && !cache.has(k)) cache.set(k, Promise.resolve(pages))
        }
      })
      for (const key of batch) loading.set(key, chain)
    }
    await Promise.all(keys.map((k) => loading.get(k)))
  }
  async function indexed(key: string) {
    const doc = docs.get(key)
    if (!doc?.current || signal.aborted) return []
    if (!cache.has(key)) await warm([key])
    if (signal.aborted) return []
    if (!cache.has(key))
      cache.set(
        key,
        readDocument(input, doc)
          .then(indexPdf)
          .catch(() => []),
      )
    return cache.get(key)!
  }

  async function answers(query: string) {
    const terms = technicalTerms(query)
    const matches: { doc: Doc; page: number }[] = []
    let reviewed = 0,
      partial = false
    const candidates = answerCandidates(docs)
    await warm(candidates.map(([k]) => k))
    for (const [key, doc] of candidates) {
      if (signal.aborted) break
      const pages = await indexed(key)
      const named = answerDocument(doc)
      if (!named && !pages.some((p) => p.terms.forum)) continue
      if (pages.length !== doc.pages || pages.some((p) => !p.text.trim() || p.ocr)) partial = true
      reviewed++
      for (const page of pages) {
        if ((named || page.terms.forum) && answerMatch(terms, page)) matches.push({ doc, page: page.page })
      }
    }
    return { matches, partial, reviewed }
  }
  async function search(
    keys: string[],
    query: string,
    limit: number,
    followUp?: { previous: string; reply: string },
    mode: 'general' | 'partidas' | 'elementos' | 'propiedades' = 'general',
  ) {
    // Score a whole collection with shared term frequencies. Otherwise a term
    // repeated on every drawing has the same weight as a unique model code.
    // Stable order allows a clarification to reuse the same corpus even when
    // title ranking has reordered the shortlist. Never use random tool keys.
    keys = [...new Set(keys)].sort((a, b) => docs.get(a)!.id.localeCompare(docs.get(b)!.id))
    await warm(keys)
    const target = technicalTerms(query)
    const fields: IndexedPage['terms'][] = []
    const leaves: { page: number; text: string }[] = []
    const origins: { document: string; page: number; fit?: ReturnType<typeof relevance> }[] = []
    const technical = !asksForTitle(query)
    for (let i = 0; i < keys.length && !signal.aborted; i += 3) {
      const batch = keys.slice(i, i + 3)
      const documents = await Promise.all(batch.map(indexed))
      for (const [j, pages] of documents.entries()) {
        for (const { page, text, terms } of pages) {
          const document = batch[j]
          const drawing = technical && /plano|lamina/.test(fold(docs.get(document)!.type))
          const body = drawing ? drawingBody(text) : text
          const fit = drawing ? relevance(query, body, body === text ? '' : text) : undefined
          fields.push(terms)
          origins.push({ document, page, fit })
          leaves.push({ page: origins.length, text: body })
        }
      }
    }
    if (!leaves.length || signal.aborted) return []
    const digest = createHash('sha256')
    for (const leaf of leaves) digest.update(leaf.text.length + ':').update(leaf.text)
    const fingerprint = digest.digest('hex')
    const depth = Math.max(16, limit * 2)
    let hits = lookup(leaves, followUp?.previous ?? query, depth, fingerprint)
    if (followUp) {
      const byPage = new Map(hits.map((h) => [h.page, h]))
      for (const extra of lookup(leaves, followUp.reply, depth, fingerprint)) {
        const base = byPage.get(extra.page)
        const combined = base && base.score > extra.score ? base : extra
        byPage.set(extra.page, {
          ...combined,
          score: extra.score * 1.2 + (base?.score ?? 0),
          matches: Math.max(extra.matches, base?.matches ?? 0),
        })
      }
      hits = [...byPage.values()]
    }
    const titles = rankDocuments(
      query,
      keys.map((k) => docs.get(k)!),
    )
    const weights = new Map(titles.map(({ i, score }) => [keys[i], 1 + Math.min(0.8, score * 0.29)]))
    const output = hits
      .map((hit) => {
        const source = origins[hit.page - 1]
        const doc = docs.get(source.document)!
        const terms = fields[hit.page - 1]
        const exactItem = target.items.some((t) => terms.items.includes(t))
        const exactModel = target.elements.some((t) => /\d/.test(t) && terms.elements.includes(t))
        const property = target.properties.some((t) => terms.properties.includes(t))
        // Index hints can break ties, but are not additional literal occurrences.
        const bonus =
          source.fit === 'stamp' || source.fit === 'foreign'
            ? 0
            : (exactItem ? (mode === 'partidas' ? 0.65 : 0.35) : 0) +
              (exactModel ? (mode === 'elementos' ? 0.35 : 0.2) : 0) +
              (property && mode === 'propiedades' ? 0.25 : 0)
        const weight =
          (1 + bonus) *
          weights.get(source.document)! *
          (source.fit === 'match'
            ? 1.35
            : source.fit === 'stamp'
              ? 0.12
              : source.fit === 'foreign'
                ? 0.55
                : 1)
        return { ...hit, ...source, code: doc.code, rev: displayRevision(doc.rev), score: hit.score * weight }
      })
      .sort((a, b) => b.score - a.score)
    const ranked = followUp || decisive(output) ? output : await rerank(output, query, signal)
    return ranked.slice(0, limit)
  }
  return { indexed, search, warm, answers }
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
        .matchAll(/(?<![\d.,])\d{1,5}(?:[.,]\d{1,3}(?!\d|\.\d)|(?=\s*(?:mm|cm|m|metros?)\b))/g),
      (m) => Number(m[0].replace(',', '.')),
    )
  }
  const seen = new Set([...evidence, observation].flatMap(values))
  return [...new Set(values(summary).filter((v) => !seen.has(v)))]
}
