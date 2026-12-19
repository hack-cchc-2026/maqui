import test from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { GET, POST } from '../app/api/work/route'
import { GET as file } from '../app/api/file/route'

test('Supabase simulado rechaza sesión ficticia, deniega selector en nube y permite reintentar tras caída', async (t) => {
  process.env.RDIF_MODE = 'supabase'
  process.env.RDIF_AI = 'openai'
  process.env.SUPABASE_URL = 'https://example.invalid'
  process.env.SUPABASE_PUBLISHABLE_KEY = 'test'
  let reachable = false
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    if (!reachable) return Response.json({ message: 'No divulgar respuesta interna' }, { status: 503 })
    return Response.json({
      id: 'test-user',
      role: 'authenticated',
      app_metadata: {},
      user_metadata: {},
      aud: 'authenticated',
      created_at: new Date().toISOString(),
    })
  })
  const url = 'https://example.invalid/api/'
  const headers = { host: 'example.invalid', cookie: 'rdif-demo=field.robles.fake' }
  const initial = await GET(new NextRequest(url + 'work', { headers }))
  const unauthorized = await file(new NextRequest(url + 'file?doc=a-103-04', { headers }))
  assert.equal(initial.status, 401)
  assert.equal(unauthorized.status, 401)
  assert.equal(calls, 0)
  const switched = () =>
    POST(
      new NextRequest(url + 'work', {
        method: 'POST',
        headers: {
          ...headers,
          cookie: 'rdif-session=mock; rdif-site=robles',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'profile', siteId: 'robles', userId: 'test-user', id: 'admin' }),
      }),
    )
  const down = await switched()
  assert.equal(down.status, 503)
  assert.doesNotMatch(await down.text(), /interna/)
  reachable = true
  const retry = await switched()
  assert.equal(retry.status, 403)
  assert.ok(calls >= 2)
})
