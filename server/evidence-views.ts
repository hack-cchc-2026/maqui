import type { Doc, Rect } from '../lib/types'

export type PageView = { doc: Doc; page: number; rect?: Rect; blocked?: string }

// Reconcile only a unique parent/detail pair. A second crop is never a
// substitute for the first one and two areas on the same page stay distinct.
export function bindViews(
  pages: Map<string, PageView>,
  compared: string[],
  sources: { page: string; kind: string }[],
) {
  const used = sources.filter((s) => s.kind === 'used')
  const linked = new Map<string, string>()
  const related = (a: string, b: string) => {
    if (a === b) return true
    const p = pages.get(a),
      q = pages.get(b)
    return (
      !!p &&
      !!q &&
      !p.blocked &&
      !q.blocked &&
      p.doc.id === q.doc.id &&
      p.doc.rev === q.doc.rev &&
      p.page === q.page &&
      Boolean(p.rect) !== Boolean(q.rect)
    )
  }
  for (const ref of new Set(compared)) {
    const exact = used.find((s) => s.page === ref)
    if (exact) {
      linked.set(ref, ref)
      continue
    }
    const matches = used.filter((s) => related(ref, s.page))
    if (matches.length !== 1 || sources.some((s) => s.page === ref && s.kind === 'discarded')) continue
    const key = matches[0].page
    if (compared.some((k) => k !== ref && related(k, key))) continue
    // Preserve the most specific inspected evidence for the reviewer.
    if (pages.get(ref)?.rect) {
      if (sources.some((s) => s.page === ref)) continue
      matches[0].page = ref
      linked.set(ref, ref)
    } else linked.set(key, ref)
  }
  return (id: string) => linked.get(id) ?? id
}
