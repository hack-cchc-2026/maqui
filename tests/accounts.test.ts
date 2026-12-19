import test from 'node:test'
import { PDFDocument } from 'pdf-lib'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GET, POST } from '../app/api/work/route'
import { closeLocal } from '../server/db'
import type { Workspace, Rdi } from '../lib/types'

test('Supabase Auth, cuentas aisladas, permisos, firmas y revocación por obra', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'maqui-auth-'))
  Object.assign(process.env, {
    RDIF_MODE: 'account',
    RDIF_DATA_DIR: dir,
    SUPABASE_URL: 'https://example.invalid',
    SUPABASE_PUBLISHABLE_KEY: 'test',
    RDIF_AI: 'demo',
  })
  t.after(async () => {
    await closeLocal()
    await rm(dir, { recursive: true, force: true })
  })
  const people = ['ana', 'bea', 'cata', 'dan'].map((name) => ({
    id: crypto.randomUUID(),
    email: name + '@example.org',
    email_confirmed_at: new Date().toISOString(),
    user_metadata: { full_name: name, role: 'admin' },
    app_metadata: {},
    aud: 'authenticated',
    created_at: new Date().toISOString(),
  }))
  const tokens = new Map<string, (typeof people)[number]>()
  t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
    const endpoint = String(url)
    if (endpoint.includes('/signup')) return Response.json(people[0])
    if (endpoint.includes('/token')) {
      const user = people.find((p) => p.email === JSON.parse(String(init?.body)).email)!
      const token = crypto.randomUUID()
      tokens.set(token, user)
      return Response.json({
        user,
        access_token: token,
        refresh_token: 'stub',
        expires_in: 3600,
        token_type: 'bearer',
      })
    }
    if (endpoint.includes('/logout')) return new Response(null, { status: 204 })
    const user = tokens.get(new Headers(init?.headers).get('authorization')?.slice(7) ?? '')
    return user ? Response.json(user) : Response.json({ error: 'invalid' }, { status: 401 })
  })
  const host = '127.0.0.1:3241',
    origin = 'http://' + host,
    url = origin + '/api/work'
  function browser() {
    const cookies = new Map<string, string>()
    return async (data?: object, status = 200) => {
      const headers = {
        host,
        origin,
        ...(data instanceof FormData ? {} : { 'content-type': 'application/json' }),
        cookie: [...cookies].map(([k, v]) => k + '=' + v).join('; '),
      }
      const response = await (data ? POST : GET)(
        new NextRequest(url, {
          headers,
          method: data ? 'POST' : 'GET',
          body: data instanceof FormData ? data : data ? JSON.stringify(data) : undefined,
        }),
      )
      const body = await response.json()
      assert.equal(response.status, status, body.error)
      if (data && 'action' in data && data.action === 'login')
        assert.match(response.headers.get('set-cookie')!, /HttpOnly/)
      for (const cookie of response.headers.getSetCookie()) {
        const [key, value] = cookie.split(';')[0].split('=')
        if (value) cookies.set(key, value)
      }
      return body as Workspace & { needsSite?: boolean; checkEmail?: boolean; ids?: string[]; focus?: string }
    }
  }
  const [admin, field, office] = [browser(), browser(), browser()]
  const password = 'solo-para-pruebas'
  await admin(undefined, 401)
  assert((await admin({ action: 'signup', name: 'ana', email: people[0].email, password })).checkEmail)
  for (const [i, b] of [admin, field, office].entries())
    assert((await b({ action: 'login', email: people[i].email, password })).needsSite)
  assert.equal((await admin()).account?.canCreate, true)
  assert.equal((await field()).account?.canCreate, false)
  await field({ action: 'newSite', name: 'No autorizada' }, 403)
  const first = await admin({ action: 'newSite', name: 'Uno' })
  const siteId = first.site.id
  const identity = (i: number) => ({ siteId, userId: people[i].id })
  const grant = (i: number, role: string) => ({
    action: 'assignMember',
    email: people[i].email,
    role,
    ...identity(0),
  })
  const pending = await admin({ ...grant(3, 'field'), canUpload: true })
  assert.equal(pending.pending?.length, 1)
  await admin({ ...identity(0), action: 'cancelMember', email: people[3].email })
  assert.equal((await admin()).pending?.length, 0)
  await admin({ ...grant(3, 'field'), canUpload: true })
  const late = browser()
  const accepted = await late({ action: 'login', email: people[3].email, password })
  assert.equal(accepted.user.canUpload, true)
  assert.equal(accepted.site.id, siteId)
  assert.equal((await admin()).pending?.length, 0)
  await admin(grant(1, 'field'))
  await admin(grant(2, 'office'))
  assert.equal((await field()).user.role, 'field')
  assert.equal((await office()).user.role, 'office')
  await field({ ...grant(2, 'office'), ...identity(1) }, 403)
  await admin(grant(1, 'admin'), 422)
  const pdf = await PDFDocument.create()
  pdf.addPage()
  const bytes = await pdf.save()
  const upload = (i: number) => {
    const form = new FormData()
    for (const [k, v] of Object.entries({
      ...identity(i),
      action: 'upload',
      code: 'AR-001',
      rev: 'A',
      type: 'Plano',
      title: 'Nivel uno',
      discipline: 'Arquitectura',
    }))
      form.set(k, v)
    form.set('file', new File([new Uint8Array(bytes)], 'test.pdf', { type: 'application/pdf' }))
    return form
  }
  await field(upload(1), 403)
  await admin({ ...identity(0), action: 'changeMember', id: people[2].id, role: 'office', canUpload: false })
  await office(upload(2), 403)
  await admin({ ...identity(0), action: 'changeMember', id: people[1].id, role: 'field', canUpload: true })
  assert.equal((await field(upload(1))).docs.length, 1)
  await admin({ ...identity(0), action: 'changeMember', id: people[1].id, role: 'field', canUpload: false })
  await field(upload(1), 403)
  await field({ ...identity(1), action: 'profile', id: 'admin' }, 403)
  await field(
    { ...identity(1), action: 'split', role: 'admin', requestId: crypto.randomUUID(), text: 'Consulta' },
    422,
  )
  const split = await field({
    ...identity(1),
    action: 'split',
    requestId: crypto.randomUUID(),
    text: 'Se requiere confirmar la posición del muro.',
  })
  const draft = (await field({ ...identity(1), action: 'create', id: split.ids![0] })).rdis[0]
  const ref = (r: Rdi) => ({ id: r.id, state: r.state, version: r.version })
  const saved = (
    await field({
      ...identity(1),
      action: 'save',
      ...ref(draft),
      content: { ...draft.content, question: '¿Dónde se ubica el muro?', subject: 'Posición del muro' },
    })
  ).rdis[0]
  const sign = (r: Rdi, i: number) => ({ ...identity(i), action: 'sign', ...ref(r) })
  await admin(sign(saved, 0), 403)
  const signed = (await field(sign(saved, 1))).rdis[0]
  const change = (role: string) => admin({ ...identity(0), action: 'changeMember', id: people[1].id, role })
  await change('office')
  await field(sign(signed, 1), 403)
  const reviewed = (await office(sign(signed, 2))).rdis[0]
  const approved = (await admin(sign(reviewed, 0))).rdis[0]
  assert.deepEqual(
    approved.signatures.map((e) => [e.by.email, e.by.role]),
    [
      [people[1].email, 'field'],
      [people[2].email, 'office'],
      [people[0].email, 'admin'],
    ],
  )
  const second = await admin({ action: 'newSite', name: 'Dos' })
  const other = second.site.id
  await field({ ...identity(1), action: 'site', id: other }, 403)
  await admin({ ...grant(1, 'field'), siteId: other })
  const switched = await field({ ...identity(1), action: 'site', id: other })
  assert.equal(switched.user.role, 'field')
  assert.equal(switched.user.canUpload, false)
  assert.equal(switched.rdis.length, 0)
  await field({ ...identity(1), action: 'site', siteId: other, id: siteId })
  await admin({ ...identity(0), action: 'site', siteId: other, id: siteId })
  await change('inactive')
  await field({ ...identity(1), action: 'split', text: 'Consulta', requestId: crypto.randomUUID() }, 403)
  assert.equal((await field()).site.id, other)
  await field({ action: 'logout' })
  await field(undefined, 401)
})
