import test from 'node:test'
import assert from 'node:assert/strict'
import { rerank } from '../server/semantic'

const candidates = [
  { score: 1, snippet: 'Roof waterproofing with asphalt shingles' },
  { score: 1, snippet: 'The access ramp handrail is made of stainless steel' },
]
const query = 'Baranda metálica en rampa de acceso'
test('Si se desactiva el modelo se conserva el orden léxico', async () => {
  const previous = process.env.RDIF_EMBEDDINGS
  try {
    process.env.RDIF_EMBEDDINGS = 'off'
    assert.equal(await rerank(candidates, query, new AbortController().signal), candidates)
  } finally {
    if (previous === undefined) delete process.env.RDIF_EMBEDDINGS
    else process.env.RDIF_EMBEDDINGS = previous
  }
  assert.equal(await rerank(candidates, query, AbortSignal.abort()), candidates)
})
test(
  'MiniLM multilingüe local reordena candidatos y reutiliza los vectores',
  { skip: process.env.RDIF_TEST_EMBEDDINGS !== '1' },
  async () => {
    for (let i = 0; i < 2; i++) {
      const result = await rerank(candidates, query, new AbortController().signal)
      assert.equal(result[0], candidates[1])
      assert.equal(result[1], candidates[0])
    }
  },
)
