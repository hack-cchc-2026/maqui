import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NextRequest } from 'next/server'
import { GET, POST } from '../app/api/work/route'
import { GET as file } from '../app/api/file/route'
import { addDocument, closeLocal, localTransaction, hash } from '../server/db'
import { lifetime } from '../server/renewal'

test('Sesión renovable de Supabase con PGlite, varias pestañas y rotación de credenciales', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'rdif-renew-'))
  Object.assign(process.env, {
    RDIF_MODE: 'account',
    RDIF_DATA_DIR: dir,
    RDIF_AI: 'demo',
    SUPABASE_URL: 'https://example.invalid',
    SUPABASE_PUBLISHABLE_KEY: 'test',
  })
  t.after(async () => {
    await closeLocal()
    await rm(dir, { recursive: true, force: true })
  })
  const user = {
    id: crypto.randomUUID(),
    email: 'persona@example.org',
    email_confirmed_at: new Date().toISOString(),
    aud: 'authenticated',
    app_metadata: {},
    user_metadata: { full_name: 'Prueba' },
  }
  let attempts = 0,
    generation = 0,
    access = '',
    refresh = '',
    failure = 0,
    changeUser = false,
    delay: (() => Promise<void>) | undefined = undefined
  let renewalExpires = 3600
  const auth = (seconds: number) => {
    access = 'access-key-' + ++generation
    refresh = 'refresh-key-' + generation
    return Response.json({
      user: changeUser ? { ...user, id: 'other' } : user,
      access_token: access,
      refresh_token: refresh,
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + seconds,
      token_type: 'bearer',
    })
  }
  t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
    if (String(url).includes('grant_type=password')) return auth(-5)
    if (String(url).includes('grant_type=refresh_token')) {
      attempts++
      assert.equal(JSON.parse(String(init?.body)).refresh_token, refresh)
      if (delay) await delay()
      if (failure) return Response.json({ message: 'secret from Auth' }, { status: failure })
      return auth(renewalExpires)
    }
    if (String(url).includes('/logout')) return new Response(null, { status: 204 })
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + access)
    return Response.json(user)
  })
  const host = '127.0.0.1:3241',
    origin = 'http://' + host
  const request = (cookie: string, data?: object, doc?: string) => {
    const req = new NextRequest(origin + '/api/' + (doc ? 'file?doc=' + doc : 'work'), {
      method: data ? 'POST' : 'GET',
      headers: { host, origin, cookie, 'content-type': 'application/json' },
      body: JSON.stringify(data),
    })
    return doc ? file(req) : data ? POST(req) : GET(req)
  }
  async function login() {
    const res = await request('', { action: 'login', email: user.email, password: 'local-test' })
    assert.equal(res.status, 200)
    const c = res.headers.getSetCookie().find((s) => s.startsWith('rdif-session='))!
    assert.match(c, /HttpOnly/i)
    assert.match(c, /SameSite=Strict/i)
    assert.match(c, new RegExp('Max-Age=' + lifetime))
    assert.doesNotMatch(c + (await res.text()), /refresh-key-|access-key-/)
    return c.split(';')[0]
  }
  const cookie = await login()
  const digest = hash(cookie.split('=')[1])
  const record = async () =>
    (
      await localTransaction((q) =>
        q<{ sealed: string }>('select sealed from rdif.sessions where digest=$1', [digest]),
      )
    )[0]
  const before = await record()
  assert.doesNotMatch(before.sealed, /refresh-key-|access-key-/)
  await closeLocal()
  renewalExpires = 45
  const result = await request(cookie, { action: 'newSite', name: 'Obra de prueba' })
  assert.equal(result.status, 200)
  const { site } = await result.json()
  const active = cookie + '; rdif-site=' + site.id
  assert.equal(attempts, 1)
  assert.notEqual(before.sealed, (await record()).sealed)
  renewalExpires = 3600
  const [tab1, tab2, missing] = await Promise.all([
    request(active),
    request(active),
    request(active, undefined, 'missing'),
  ])
  assert.equal(attempts, 2)
  for (const response of [tab1, tab2]) {
    assert.equal(response.status, 200)
    assert.equal((await response.json()).user.role, 'admin')
  }
  assert.equal(missing.status, 404)
  assert.equal((await request(active)).status, 200)
  assert.equal(attempts, 2)
  await request(active, { action: 'logout' })
  assert.equal((await request(active)).status, 401)
  assert.equal(await record(), undefined)

  const document = Buffer.from('%PDF-1.7\n%%EOF')
  await localTransaction((q) =>
    addDocument(
      { q, site },
      {
        id: 'doc',
        code: 'P-01',
        rev: '0',
        title: 'Plano',
        type: 'Plano',
        discipline: 'General',
        pages: 1,
        current: true,
      },
      document,
    ),
  )
  const pdfCookie = (await login()) + '; rdif-site=' + site.id
  const pdf = await request(pdfCookie, undefined, 'doc')
  assert.equal(pdf.status, 200)
  assert.match(pdf.headers.get('set-cookie')!, /rdif-session=.*HttpOnly/i)
  assert.deepEqual(Buffer.from(await pdf.arrayBuffer()), document)
  const tampered = await login()
  await localTransaction((q) =>
    q("update rdif.sessions set sealed='invalid' where digest=$1", [hash(tampered.split('=')[1])]),
  )
  assert.equal((await request(tampered)).status, 401)
  const timeout = await login()
  await localTransaction((q) =>
    q("update rdif.sessions set expires_at=now()-interval '1 day' where digest=$1", [
      hash(timeout.split('=')[1]),
    ]),
  )
  assert.equal((await request(timeout)).status, 401)
  const retry = await login()
  failure = 429
  const unavailable = await request(retry)
  assert.equal(unavailable.status, 503)
  assert.doesNotMatch(await unavailable.text(), /secret/)
  failure = 0
  assert.equal((await request(retry)).status, 200)
  const revoked = await login()
  failure = 400
  assert.equal((await request(revoked)).status, 401)
  const count = attempts
  failure = 0
  assert.equal((await request(revoked)).status, 401)
  assert.equal(attempts, count)
  const other = await login()
  changeUser = true
  assert.equal((await request(other)).status, 401)
  changeUser = false
  const racing = await login()
  const started = Promise.withResolvers<void>(),
    finish = Promise.withResolvers<void>()
  delay = async () => {
    started.resolve()
    await finish.promise
  }
  const pending = request(racing)
  await started.promise
  try {
    assert.equal((await request(racing, { action: 'logout' })).status, 200)
  } finally {
    finish.resolve()
  }
  assert.equal((await pending).status, 401)
  assert.equal((await request(racing)).status, 401)
})
