import { displayRevision } from './revision'
import type { Finding, Rdi, Source } from './types'

// An older draft may predate a verified re-investigation of the same pages.
// Never merge a different document revision, a different page or a manual draft.
export function matchingPrecedence(sources: Source[], finding?: Finding) {
  if (!finding?.verified || finding.outcome !== 'new' || sources.some((s) => s.precedence)) return
  const used = finding.sources.filter((s) => s.kind === 'used')
  const rules = used.filter((s) => s.precedence)
  if (!rules.length) return
  const pages = (list: Source[]) =>
    new Set(
      list
        .filter((s) => s.kind === 'used' && !s.precedence)
        .map((s) => JSON.stringify([s.docId, s.rev, s.page])),
    )
  const cited = pages(sources)
  const verified = pages(used)
  if (cited.size && cited.size === verified.size && [...cited].every((key) => verified.has(key))) return rules
}

export function documentSources(r: Pick<Rdi, 'content' | 'additionalPrecedence'>) {
  return r.additionalPrecedence?.length
    ? [...r.content.sources, ...r.additionalPrecedence]
    : r.content.sources
}

// Only abbreviate a complete sequence of recognized items, in printed order.
// Never synthesize an order by joining lists from different documents.
function printedOrder(sources: Source[]) {
  const labels = [
    [/^(?:las )?consultas y aclaraciones\b/, 'consultas y aclaraciones'],
    [/^(?:las )?instrucciones y criterios de la inspección técnica de obra\b/, 'criterios de la ITO'],
    [/^(?:los )?planos de detalles?\b/, 'planos de detalle'],
    [
      /^(?:las )?especificaciones técnicas generales y las de cada especialidad\b/,
      'EETT generales y por especialidad',
    ],
    [/^(?:las )?bases administrativas especiales\.?$/, 'bases especiales'],
    [/^(?:las )?bases administrativas generales\.?$/, 'bases generales'],
    [/^(?:el )?contrato\.?$/, 'contrato'],
    [/^(?:los )?planos\.?$/, 'planos'],
    [/^(?:las )?especificaciones técnicas\.?$/, 'EETT'],
  ] as const
  for (const [index, source] of sources.entries()) {
    if (!source.precedence || source.criterion !== 'Orden documental') continue
    let text = source.note
    for (const part of sources.slice(index + 1)) {
      if (
        part.docId !== source.docId ||
        !part.precedence ||
        part.criterion !== 'Orden documental (continuación)'
      )
        break
      text += ' ' + part.note
    }
    if (
      /…|excepto|salvo|no obstante|inverso|menor a mayor|condicionad|únicamente|solo si|cuando|en caso de que/i.test(
        text,
      )
    )
      continue
    const items = text
      .toLowerCase()
      .split(/\s+(?:•|-)\s+/)
      .slice(1)
    const list = items.map((item) => labels.find(([rule]) => rule.test(item))?.[1])
    if (list.length >= 2 && list.length <= 5 && list.every(Boolean) && new Set(list).size === list.length)
      return (
        'En ' +
        source.code +
        ' figuran, en orden, ' +
        list.slice(0, -1).join(', ') +
        ' y ' +
        list.at(-1) +
        '.'
      )
  }
}

// Present each revision once, preserving the page links in the detailed view.
export function precedenceNote(sources: Source[]) {
  const documents = new Map<string, { label: string; pages: Set<number> }>()
  const evidence = new Set<string>()
  for (const s of sources) {
    if (s.kind !== 'used') continue
    if (!s.precedence) {
      evidence.add(s.docId)
      continue
    }
    const group = documents.get(s.docId) ?? {
      label: s.code + ' Rev. ' + displayRevision(s.rev),
      pages: new Set<number>(),
    }
    group.pages.add(s.page)
    documents.set(s.docId, group)
  }
  if (!documents.size) return
  const references = Array.from(
    documents.values(),
    ({ label, pages }) => label + (pages.size > 1 ? ' págs. ' : ' pág. ') + [...pages].join(', '),
  ).join(' · ')
  const guidance =
    evidence.size === 1
      ? 'La prelación entre documentos no resuelve por sí sola una diferencia interna.'
      : 'Verificar el alcance de la prelación y sus excepciones antes de definir el criterio aplicable.'
  const order = evidence.size > 1 ? printedOrder(sources) : undefined
  return { references, guidance: order ? order + ' Revisar alcance y excepciones.' : guidance }
}
