import { disciplines } from '../lib/catalog'
import type { Doc, Source } from '../lib/types'
import { indexPdf } from './document-index'
import { fold } from './topics'

type Metadata = { disciplines?: string; projectId?: string }

// Only accept a complete field in the technical bases. A bare ID, a tender
// number, a property roll or an identifier copied from a signature is not enough.
function projectCodes(text: string) {
  const codes = []
  for (const line of text.split(/\r?\n/)) {
    const field = line
      .trim()
      .match(
        /^((?:id|identificador|c[oó]digo)\s+(?:(?:de|del)\s+)?proyecto|c[oó]digo\s+bip)(?:\s+n[º°.])?(?:\s*[:#-]\s*|\s+)([a-z0-9][a-z0-9_./-]{1,46}[a-z0-9])$/i,
      )
    if (!field) continue
    const [, label, code] = field
    if (!/\d/.test(code)) continue
    if (!/bip/i.test(label) && /^[\d.]{7,10}-[\dk]$/i.test(code)) continue
    if (/^(?:\d+-\d+-[a-z]+\d+|(?:rut|rol|contrato|licitacion)[-_.]?\d.*)$/i.test(code)) continue
    codes.push(code)
  }
  return codes
}

const labels = new Map(disciplines.slice(1).map((name) => [fold(name), name]))
const area = [...labels.keys()].join('|')
function namedAreas(text: string, prefix: string) {
  const pattern = new RegExp('\\b(?:' + prefix + ')\\s*[:.-]?\\s*(' + area + ')\\b', 'g')
  return new Set(Array.from(fold(text).matchAll(pattern), (m) => labels.get(m[1])!))
}

const plans = 'planos?(?: y detalles?)? de'
const technical = /\b(?:bases tecnicas|especificaciones tecnicas|eett)\b/

// A general drawing may be identified by a specification that explicitly
// names its drawings. Require the same heading on the cited drawing and
// restrict the reference to the corresponding numbered paragraph.
function linkedAreas(specification: string, drawing: string) {
  const results = new Set<string>()
  const normalized = fold(drawing).replace(/\s+/g, ' ')
  for (const block of fold(specification).split(/(?=^[ \t]*\d+(?:\.\d+)*[.)]?[ \t]+)/m)) {
    const heading = block
      .trim()
      .match(/^\d+(?:\.\d+)*[.)]?\s+([^\n]{4,100})\n/)?.[1]
      ?.trim()
      .replace(/\s+/g, ' ')
    if (!heading || !/[a-z]{3,} [a-z]{3,}/.test(heading) || !normalized.includes(heading)) continue
    for (const name of namedAreas(block.replace(/\s+/g, ' '), plans)) results.add(name)
  }
  return results
}

export async function requestMetadata(
  docs: Doc[],
  sources: Source[],
  read: (id: string) => Promise<Uint8Array>,
): Promise<Metadata> {
  const fields: Metadata = {}
  const current = docs.filter((d) => d.current)
  const used = current.flatMap((doc) => {
    const pages = new Set(
      sources
        .filter(
          (s) =>
            s.kind === 'used' &&
            !s.precedence &&
            s.docId === doc.id &&
            s.code === doc.code &&
            s.rev === doc.rev &&
            Number.isInteger(s.page) &&
            s.page >= 1 &&
            s.page <= doc.pages,
        )
        .map((s) => s.page),
    )
    return pages.size ? [{ doc, pages }] : []
  })
  const drawings = used.filter(({ doc }) => /\b(?:plano|lamina)\b/.test(fold(doc.type)))
  const specs = current.filter((doc) => technical.test(fold(doc.type + ' ' + doc.title)))
  const codes = new Set<string>()
  const areas = new Set<string>()
  const unknown: string[] = []
  const cited: string[] = []
  const load = async (doc: Doc) => {
    try {
      return await indexPdf(await read(doc.id))
    } catch {
      // Optional defaults must never prevent manual drafting.
      return []
    }
  }
  for (const { doc, pages } of drawings) {
    const text = (await load(doc))
      .filter((p) => pages.has(p.page) && !p.ocr)
      .map((p) => p.text)
      .join('\n')
    const explicit = namedAreas(text, 'especialidad')
    const titles = namedAreas(
      text
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => /^planos? de /i.test(line))
        .join('\n'),
      plans,
    )
    const catalog = labels.get(fold(doc.discipline.trim()))
    if (explicit.size === 1) areas.add([...explicit][0])
    else if (explicit.size > 1 || titles.size > 1) continue
    else if (titles.size === 1) areas.add([...titles][0])
    else if (catalog) areas.add(catalog)
    else if (!explicit.size && !titles.size && text) unknown.push(text)
  }
  // Do not select the first project code when the set of bases is ambiguous
  // or could not be checked in full. No external model call is needed here.
  let complete = true
  for (const doc of specs) {
    const pages = used.find((u) => u.doc.id === doc.id)?.pages
    if (!complete && !(pages && unknown.length)) continue
    const index = await load(doc)
    if (index.length !== doc.pages) complete = false
    for (const p of index) {
      if (p.ocr) continue
      if (complete) for (const code of projectCodes(p.text)) codes.add(code)
      if (pages?.has(p.page)) cited.push(p.text)
    }
  }
  for (const drawing of unknown) {
    const linked = new Set(cited.flatMap((page) => [...linkedAreas(page, drawing)]))
    if (linked.size === 1) areas.add([...linked][0])
  }
  if (areas.size) fields.disciplines = [...areas].join(' · ')
  if (complete && codes.size === 1) fields.projectId = [...codes][0]
  return fields
}
