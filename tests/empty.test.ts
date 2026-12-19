import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { afterEach, beforeEach } from 'node:test'
import { NextRequest } from 'next/server'
import { PDFDocument } from 'pdf-lib'
import { GET as file } from '../app/api/file/route'
import { GET, POST } from '../app/api/work/route'
import type { Workspace } from '../lib/types'
import { addDocument, closeLocal, transaction } from '../server/db'

let dir: string
beforeEach(async () => {
  process.env.RDIF_MODE = 'demo'
  process.env.RDIF_AI = 'demo'
  delete process.env.RDIF_TEST_FIXTURES
  delete process.env.RAILWAY_ENVIRONMENT
  dir = await mkdtemp(join(tmpdir(), 'rdif-obra-'))
  process.env.RDIF_DATA_DIR = dir
})
afterEach(async () => {
  await closeLocal()
  await rm(dir, { recursive: true, force: true })
})

const host = '127.0.0.1:3241'
const origin = 'http://' + host
const url = origin + '/api/work'
const create = { action: 'createSite', name: 'Obra de prueba' }
const read = (cookie = '') => GET(new NextRequest(url, { headers: { host, cookie } }))
function post(body: object, cookie = '', source: string | null = origin) {
  const headers = new Headers({ host, cookie })
  if (source) headers.set('origin', source)
  if (!(body instanceof FormData)) headers.set('Content-Type', 'application/json')
  return POST(
    new NextRequest(url, {
      method: 'POST',
      headers,
      body: body instanceof FormData ? body : JSON.stringify(body),
    }),
  )
}
function cookieFrom(response: Response) {
  const cookie = response.headers.get('set-cookie')
  assert.match(cookie ?? '', /^rdif-demo=.*; HttpOnly; SameSite=strict/i)
  return cookie!.split(';')[0]
}
async function workspace(response: Response): Promise<Workspace> {
  assert.equal(response.status, 200)
  const w = await response.json()
  assert.equal(w.examples, false)
  return w
}

test('El arranque vacío solo informa del modo y la IA. El alta requiere origen local y datos válidos', async () => {
  for (const ai of ['demo', 'openai']) {
    process.env.RDIF_AI = ai
    const response = await read()
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('set-cookie'), null)
    const data = await response.json()
    assert.equal(typeof data.model, 'string')
    assert.deepEqual(data, { needsSite: true, mode: 'demo', ai, model: data.model })
  }
  for (const source of [null, 'https://externo.invalid', 'https://' + host, 'http://localhost:3241']) {
    assert.equal((await post(create, '', source)).status, 403)
  }
  for (const input of [
    { name: '   ' },
    { name: 'x'.repeat(121) },
    { name: 'Obra\u0000incompleta' },
    { names: { field: 'x'.repeat(81), admin: '', office: '' } },
    { names: { field: '', admin: '', office: '', otro: 'x' } },
    { siteId: crypto.randomUUID() },
  ]) {
    assert.equal((await post({ ...create, ...input })).status, 422)
  }
  assert.equal((await post({ action: 'profile', userId: 'office', siteId: 'x', id: 'admin' })).status, 401)
  assert.equal((await (await read()).json()).needsSite, true)
  process.env.RDIF_MODE = 'supabase'
  assert.equal((await read()).status, 401)
  assert.equal((await post(create)).status, 403)
})

test('Un fallo al crear los perfiles revierte la obra completa y permite reintentar sin nombres', async () => {
  const local = { userId: 'office' }
  await transaction(local, (q) => q("alter table rdif.members add constraint fallo check (role <> 'admin')"))
  assert.equal((await post(create)).status, 503)
  assert.equal((await (await read()).json()).needsSite, true)
  await transaction(local, (q) => q('alter table rdif.members drop constraint fallo'))
  const w = await workspace(await post(create))
  assert.deepEqual(Object.fromEntries(w.members.map((m) => [m.role, m.name])), {
    field: 'Terreno',
    office: 'Oficina técnica',
    admin: 'Administración',
  })
})

test('Dos altas simultáneas producen una sola obra, sin muestras, con folio inicial 1', async () => {
  const names = { field: '  ', office: '  Coordinación  ', admin: 'Dirección' }
  const requests = await Promise.all([1, 2].map(() => post({ ...create, name: '  ' + create.name, names })))
  assert.deepEqual(requests.map((response) => response.status).sort(), [200, 409])
  const response = requests.find((r) => r.ok)!
  const w = await workspace(response)
  assert.equal(w.site.name, create.name)
  assert.match(w.site.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.deepEqual(w.sites, [w.site])
  assert.deepEqual(w.user, { id: 'office', role: 'office', name: 'Coordinación' })
  assert.deepEqual(w.members.map((m) => m.name).sort(), ['Coordinación', 'Dirección', 'Terreno'])
  assert.deepEqual([w.docs, w.issues, w.rdis], [[], [], []])
  assert.equal((await post(create, cookieFrom(response))).status, 409)
  const rows = await transaction({ userId: w.user.id }, (q) =>
    q('select id, next_folio, (select count(*)::int from rdif.files) as files from rdif.sites'),
  )
  assert.deepEqual(rows, [{ id: w.site.id, next_folio: 1, files: 0 }])
})

test('La oficina carga un PDF propio. La sesión respeta los permisos y la obra persiste al reiniciar', async () => {
  const response = await post(create)
  const cookie = cookieFrom(response)
  const w = await workspace(response)
  const siteId = w.site.id
  const pdf = await PDFDocument.create()
  pdf.addPage().drawText('Plano de prueba para la obra local')
  const bytes = await pdf.save()
  const upload = (userId: string, session: string) => {
    const body = new FormData()
    for (const [key, value] of Object.entries({
      action: 'upload',
      userId,
      siteId,
      code: 'PL-01',
      rev: 'A',
      title: 'Plano local',
      type: 'Referencia',
      discipline: 'Arquitectura',
    }))
      body.set(key, value)
    body.set('file', new File([new Uint8Array(bytes)], 'plano.pdf', { type: 'application/pdf' }))
    return post(body, session)
  }
  const uploaded = await workspace(await upload('office', cookie))
  assert.equal(uploaded.docs.length, 1)
  const [doc] = uploaded.docs
  assert.equal(doc.pages, 1)
  assert.equal(doc.code, 'PL-01')
  assert.equal((await upload('office', cookie)).status, 409)
  const profile = { action: 'profile', siteId, userId: 'office', id: 'field' }
  const other = crypto.randomUUID()
  assert.equal((await post({ ...profile, siteId: other }, cookie)).status, 409)
  assert.equal((await post({ ...profile, action: 'site', id: other }, cookie)).status, 403)
  const switched = await post(profile, cookie)
  const fieldCookie = cookieFrom(switched)
  const field = await workspace(switched)
  assert.equal(field.user.role, 'field')
  assert.equal(field.site.id, siteId)
  assert.deepEqual(await workspace(await read(fieldCookie)), field)
  assert.equal((await upload('field', fieldCookie)).status, 403)
  assert.equal((await upload('office', fieldCookie)).status, 409)

  await closeLocal()
  assert.deepEqual(await workspace(await read()), uploaded)
  assert.deepEqual(await workspace(await read(fieldCookie + 'x')), uploaded)
  assert.equal((await post(create)).status, 409)
  const download = (cookie: string) =>
    file(new NextRequest(origin + '/api/file?doc=' + doc.id, { headers: { host, cookie } }))
  assert.equal((await download('')).status, 401)
  const saved = await download(cookie)
  assert.equal(saved.status, 200)
  assert.deepEqual(new Uint8Array(await saved.arrayBuffer()), bytes)
})

test('La revisión 0 no duplica la antigua SR ni altera su identificador o su vigencia', async () => {
  const { site, user } = await workspace(await post(create))
  const local = { userId: user.id }
  const pdf = await PDFDocument.create()
  pdf.addPage()
  const bytes = await pdf.save()
  const upload = (rev: string) =>
    transaction(local, (q) =>
      addDocument(
        { q, site },
        {
          id: crypto.randomUUID(),
          code: 'PL-01',
          rev,
          title: 'Plano',
          type: 'Plano',
          discipline: 'Arquitectura',
          pages: 1,
          current: true,
        },
        bytes,
      ),
    )
  const history = () =>
    transaction(local, (q) =>
      q<{ rev: string; current: boolean }>('select id, rev, current from rdif.revisions order by rev'),
    )
  await upload('SR')
  assert.equal((await history())[0].rev, '0')
  // Simula un registro anterior a esta convención en la base temporal.
  await transaction(local, (q) => q("update rdif.revisions set rev='SR' where rev='0'"))
  const before = await history()
  await assert.rejects(upload('0'), /revisión ya está registrada/)
  assert.deepEqual(await history(), before)
  await upload('01')
  const [newest, original] = await history()
  assert.equal(newest.rev, '01')
  assert.equal(newest.current, true)
  assert.deepEqual(original, { ...before[0], current: false })
  await assert.rejects(upload('0'), /revisión ya está registrada/)
})
