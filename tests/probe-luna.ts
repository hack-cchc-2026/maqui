// Explicit opt-in only. No credentials or document text in diagnostics.
import { openingExample } from '../lib/examples'
import { samples } from '../server/pdf-samples'
import { analyze, AnalysisError, split } from '../server/analysis'
async function main() {
  if (process.env.RDIF_AI !== 'openai' || !process.env.OPENAI_API_KEY)
    throw new AnalysisError('Requiere RDIF_AI=openai y OPENAI_API_KEY.')
  const rows = await samples()
  const issue = {
    ...split(openingExample)[0],
    id: 'visual',
    authorId: 'prueba',
  }
  const start = performance.now()
  const f = await analyze({
    issue,
    docs: rows.map((r) => r.doc),
    issued: [],
    read: async (id) => rows.find((r) => r.doc.id === id)!.bytes,
  })
  const used = f.sources.filter((s) => s.kind === 'used')
  const rejected = f.sources.some(
    (s) => s.code === 'A-107' && s.rev === '01' && s.page === 2 && s.kind === 'discarded',
  )
  const ok =
    f.outcome === 'new' &&
    /\b200 mm/.test(f.summary) &&
    used.some(
      (s) => s.code === 'A-103' && s.rev === '04' && s.page === 1 && /^1\.?200\s*mm$/i.test(s.value ?? ''),
    ) &&
    used.some(
      (s) => s.code === 'E-203' && s.rev === '02' && s.page === 1 && /^1\.?000\s*mm$/i.test(s.value ?? ''),
    ) &&
    rejected &&
    !used.some((s) => s.code === 'A-107')
  console.log(
    JSON.stringify(
      {
        ok,
        ms: Math.round(performance.now() - start),
        outcome: f.outcome,
        delta200: /\b200 mm/.test(f.summary),
        sources: f.sources.map((s) => ({
          code: s.code,
          rev: s.rev,
          page: s.page,
          kind: s.kind,
          value: /^[\d ,.]+(?:mm|cm|m)$/i.test(s.value ?? '') ? s.value : undefined,
        })),
      },
      null,
      2,
    ),
  )
  if (!ok) process.exitCode = 1
}
main().catch((err) => {
  console.error(err instanceof AnalysisError ? err.message : 'No se pudo completar el ensayo visual.')
  process.exitCode = 1
})
