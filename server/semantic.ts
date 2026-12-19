import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const root = join(homedir(), '.cache', 'rdif', 'minilm-v1')
const python = join(root, 'venv', 'bin', 'python')
const worker = join(process.cwd(), 'scripts', 'semantic.py')
const dimensions = 384
const vectors = new Map<string, Float32Array>()
let busy = 0

// Inputs never reach the shell, process list, temp files or a network service.
async function encode(texts: string[], signal: AbortSignal) {
  const keys = texts.map((t) => createHash('sha256').update(t).digest('hex'))
  const missing = new Map<string, string>()
  const local = new Map<string, Float32Array>()
  keys.forEach((key, i) => {
    const hit = vectors.get(key)
    if (hit) local.set(key, hit)
    else missing.set(key, texts[i])
  })
  if (missing.size) {
    if (busy >= 2) return
    busy++
    try {
      const bytes = await new Promise<Buffer>((resolve, reject) => {
        const child = execFile(
          python,
          ['-I', worker, root],
          {
            encoding: 'buffer',
            timeout: 3200,
            signal,
            killSignal: 'SIGKILL',
            maxBuffer: 64000,
            env: {
              NODE_ENV: process.env.NODE_ENV,
              OPENBLAS_NUM_THREADS: '1',
              OMP_NUM_THREADS: '1',
              TOKENIZERS_PARALLELISM: 'false',
              HF_HUB_OFFLINE: '1',
            },
          },
          (err, data) => (err ? reject(err) : resolve(data)),
        )
        child.stdin?.on('error', reject)
        child.stdin?.end(JSON.stringify([...missing.values()]))
      })
      if (bytes.length !== 4 * dimensions * missing.size) return
      let offset = 0
      for (const key of missing.keys()) {
        const v = new Float32Array(dimensions)
        for (let i = 0; i < dimensions; i++, offset += 4) v[i] = bytes.readFloatLE(offset)
        if (!v.every(Number.isFinite)) return
        if (vectors.size >= 1024) vectors.delete(vectors.keys().next().value!)
        vectors.set(key, v)
        local.set(key, v)
      }
    } finally {
      busy--
    }
  }
  return keys.map((k) => local.get(k)!)
}

type Candidate = { score: number; snippet: string }
export async function rerank<T extends Candidate>(
  sorted: T[],
  query: string,
  signal: AbortSignal,
): Promise<T[]> {
  if (
    sorted.length < 2 ||
    !query.trim() ||
    signal.aborted ||
    process.env.RDIF_EMBEDDINGS === 'off' ||
    !existsSync(python)
  )
    return sorted
  const shortlist = sorted.slice(0, 16)
  const texts = [query, ...shortlist.map((r) => r.snippet)].map((s) =>
    s.replace(/\s+/g, ' ').trim().slice(0, 640),
  )
  const encoded = await encode(texts, signal).catch(() => undefined)
  if (!encoded || signal.aborted) return sorted
  const [q, ...pages] = encoded
  const max = Math.max(sorted[0].score, 1)
  // Preserve exact code hits and original scores. Only rerank authorized candidates.
  const ranked = shortlist.map((row, i) => ({
    row,
    weight: (0.78 * row.score) / max + 0.22 * pages[i].reduce((s, v, k) => s + v * q[k], 0),
  }))
  return ranked
    .sort((a, b) => b.weight - a.weight)
    .map((r) => r.row)
    .concat(sorted.slice(shortlist.length))
}
