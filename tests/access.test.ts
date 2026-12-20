import { checkNotices } from './signature-notices'
import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPair, SignJWT } from 'jose'
import { localInspector, verifyIdentity } from '../server/access'
import { NextRequest } from 'next/server'
import { GET, POST } from '../app/api/work/route'

test('Access comprueba emisor, aplicación, caducidad, firma y correo', async () => {
  const keys = await generateKeyPair('RS256')
  const sign = (exp: number) =>
    new SignJWT({ email: 'A@example.org' })
      .setProtectedHeader({ alg: 'RS256' })
      .setIssuer('https://team.cloudflareaccess.com')
      .setSubject('example')
      .setAudience('app')
      .setExpirationTime(exp)
      .sign(keys.privateKey)
  const jwt = await sign(Math.floor(Date.now() / 1000) + 60)
  const verify = (
    token = jwt,
    aud = 'app',
    issuer = 'https://team.cloudflareaccess.com',
    key = keys.publicKey,
  ) => verifyIdentity(token, issuer, aud, async () => key)
  assert.equal(await verify(), 'a@example.org')
  await assert.rejects(verify(jwt, 'another'))
  await assert.rejects(verify(jwt, 'app', 'https://another.cloudflareaccess.com'))
  await assert.rejects(verify(await sign(1)))
  await assert.rejects(verify(jwt, 'app', undefined, (await generateKeyPair('RS256')).publicKey))
})
test('El acceso público valida la identidad y los avisos de firma se aíslan por obra y rol', async () => {
  const host = 'rdi.example.org'
  Object.assign(process.env, {
    RDIF_MODE: 'account',
    RDIF_ACCESS_HOST: host,
    RDIF_ACCESS_TEAM: 'example',
    RDIF_ACCESS_AUD: 'app',
  })
  const headers = {
    host,
    'x-forwarded-proto': 'https',
    'cf-access-authenticated-user-email': 'user@example.org',
  }
  const url = 'https://' + host + '/api/work'
  assert.equal((await GET(new NextRequest(url, { headers }))).status, 403)
  assert.equal(
    (await GET(new NextRequest(url, { headers: { ...headers, 'cf-access-jwt-assertion': 'invalid' } })))
      .status,
    403,
  )
  assert.equal(
    (await GET(new NextRequest(url, { headers: { ...headers, host: 'otro.example.org' } }))).status,
    403,
  )
  assert.equal(
    (
      await POST(
        new NextRequest(url, {
          method: 'POST',
          headers: { host: 'localhost', origin: 'https://otro.example.org' },
        }),
      )
    ).status,
    403,
  )
  const loopback = '127.0.0.1:3241'
  const local = (headers: Record<string, string>) =>
    localInspector(
      new NextRequest('http://' + loopback + '/api/inspector', { headers: { host: loopback, ...headers } }),
    )
  delete process.env.RDIF_INSPECTOR_PORT
  assert.equal(local({}), false)
  process.env.RDIF_INSPECTOR_PORT = '3241'
  assert.equal(local({}), true)
  assert.equal(local({ host }), false)
  assert.equal(local({ 'cf-access-jwt-assertion': 'example' }), false)
  assert.equal(local({ 'x-forwarded-host': host }), false)
  assert.equal(local({ origin: 'https://' + host }), false)
  assert.equal(local({ host: '127.0.0.1:3242' }), false)
  delete process.env.RDIF_INSPECTOR_PORT
  await checkNotices()
})
