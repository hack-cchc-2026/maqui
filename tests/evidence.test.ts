import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evidenceGroups } from '../lib/evidence'
test('El visor destaca una limitación de lectura sin convertirla en respaldo', () => {
  const source = {
    kind: 'consulted' as const,
    docId: 'prueba',
    page: 2,
    code: 'S',
    rev: '01',
    note: 'Texto ilegible en la copia',
  }
  const unrelated = { ...source, note: 'La página contiene convenciones generales' }
  const { discarded, ignored, used } = evidenceGroups([source, unrelated])
  assert.deepEqual(discarded, [{ ...source, kind: 'discarded' }])
  assert.deepEqual(ignored, [unrelated])
  assert.equal(used.length, 0)
  assert.equal(source.kind, 'consulted')
})
