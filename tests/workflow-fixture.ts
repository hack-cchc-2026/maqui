import { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { closeLocal, scoped } from '../server/db'
import { workspace } from '../server/repository'
import { execute } from '../server/service'
import { command } from '../server/input'
import type { Role, Rdi, Workspace } from '../lib/types'

export function workflowFixture() {
  let dir: string
  before(async () => {
    process.env.RDIF_MODE = 'demo'
    process.env.RDIF_AI = 'demo'
    process.env.RDIF_TEST_FIXTURES = '1'
    delete process.env.RAILWAY_ENVIRONMENT
    dir = await mkdtemp(join(tmpdir(), 'rdif-ensayo-'))
    process.env.RDIF_DATA_DIR = dir
  })
  after(async () => {
    await closeLocal()
    await rm(dir, { recursive: true, force: true })
  })

  const observation =
    'Baño del departamento 304 en la torre B, piso 3. Los planos de arquitectura y estructuras difieren en el ancho del vano V-01 entre los ejes B y C.'
  const request = (userId: Role, action: string, payload: object = {}) => {
    const s = { userId, siteId: 'robles' }
    return execute(s, command.parse({ ...s, action, ...payload }))
  }
  const field = { userId: 'field', siteId: 'robles' }
  const work = () => scoped(field, false, workspace)
  const lookup = (w: Workspace, id: string) => w.rdis.find((r) => r.id === id)!
  const ref = (r: Rdi) => ({ id: r.id, state: r.state, version: r.version })
  const step = async (user: Role, r: Rdi, action = 'sign', body: object = {}) =>
    lookup(
      await request(user, action, {
        ...ref(r),
        ...(action === 'issue' ? { emission: { priority: 'Alta', required: '2027-02-20' } } : {}),
        ...body,
      }),
      r.id,
    )
  const single = async (user: Role = 'field', text = observation) => {
    const w = await request(user, 'split', { text, requestId: crypto.randomUUID() })
    assert.equal(w.ids?.length, 1)
    const d = await request(user, 'create', { id: w.ids![0] })
    return lookup(d, d.focus!)
  }
  async function proposal(r: Rdi) {
    const user = r.author.role
    const w = await request(user, 'analyze', { id: r.issueId })
    const f = w.issues.find((i) => i.id === r.issueId)!.finding!
    const content = {
      ...r.content,
      question: f.question,
      background: f.summary,
      pending: f.pending,
      sources: f.sources.filter((s) => s.kind === 'used'),
    }
    return step(user, r, 'save', { content })
  }
  return { observation, request, field, work, lookup, ref, step, single, proposal }
}
