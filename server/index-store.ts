import { gzip, gunzip } from 'node:zlib'
import { promisify } from 'node:util'
import type { Query } from './db'
import type { IndexedPage } from '../lib/types'
import { indexPdf } from './document-index'

const compress = promisify(gzip)
const decompress = promisify(gunzip)
const version = 1
const maxBytes = 24 * 1024 * 1024

export async function prepareIndex(bytes: Uint8Array, count: number) {
  const pages = await indexPdf(bytes)
  if (pages.length !== count || !pages.some((p) => p.text.trim())) return
  const data = JSON.stringify(pages)
  if (Buffer.byteLength(data) > maxBytes) return
  return compress(data, { level: 3 })
}

// Match the immutable file, not its editable business code. A replaced file
// cannot inherit the index, even if indexing completes after the replacement.
export async function storeIndex(q: Query, site: string, id: string, hash: string, payload: Uint8Array) {
  await q(
    `insert into rdif.document_index(site_id,revision_id,sha256,version,payload)
   select r.site_id,r.id,f.sha256,$4,$5 from rdif.revisions r join rdif.files f using(site_id,id)
   where r.site_id=$1 and r.id=$2 and f.sha256=$3
   on conflict(site_id,revision_id) do update set
   sha256=excluded.sha256,version=excluded.version,payload=excluded.payload`,
    [site, id, hash, version, payload],
  )
}

export async function loadIndexes(q: Query, site: string, ids: string[]) {
  const result = new Map<string, IndexedPage[]>()
  if (!ids.length) return result
  const rows = await q<{ id: string; pages: number; payload: Uint8Array }>(
    `select r.id,r.pages,i.payload from rdif.revisions r
   join rdif.files f using(site_id,id)
   join rdif.document_index i on i.site_id=r.site_id and i.revision_id=r.id and i.sha256=f.sha256
   where r.site_id=$1 and r.current and i.version=$2 and r.id in (select jsonb_array_elements_text($3::text::jsonb))`,
    [site, version, JSON.stringify(ids)],
  )
  for (const { id, pages, payload } of rows) {
    try {
      const entries: IndexedPage[] = JSON.parse(
        (await decompress(payload, { maxOutputLength: maxBytes })).toString(),
      )
      if (
        entries.length === pages &&
        entries.every(
          (e, i) =>
            e.page === i + 1 &&
            typeof e.text === 'string' &&
            [e.terms.items, e.terms.elements, e.terms.properties].every(Array.isArray),
        )
      )
        result.set(id, entries)
    } catch {
      /* Corrupt or stale derived data is a cache miss. */
    }
  }
  return result
}
