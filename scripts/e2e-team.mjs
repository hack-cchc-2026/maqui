// Servidor efímero con identidad simulada. No utiliza cuentas reales ni envía correos.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { browserPath } from './browser.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const require = createRequire(import.meta.url)
const users = new Map()
const server = createServer(async (req, res) => {
  let s = ''
  for await (const chunk of req) s += chunk
  const data = JSON.parse(s || '{}')
  res.setHeader('Content-Type', 'application/json')
  if (req.url.includes('token')) {
    const id = crypto.randomUUID()
    const user = {
      id,
      email: data.email,
      email_confirmed_at: new Date().toISOString(),
      user_metadata: { full_name: data.email.split('@')[0] },
      aud: 'authenticated',
      app_metadata: {},
    }
    users.set(id, user)
    res.end(
      JSON.stringify({
        user,
        expires_in: 3600,
        token_type: 'bearer',
        access_token: id,
        refresh_token: 'mock',
      }),
    )
  } else res.end(JSON.stringify(users.get(req.headers.authorization?.slice(7)) || {}))
}).listen(0, '127.0.0.1')
await once(server, 'listening')
const dir = await mkdtemp(join(tmpdir(), 'maqui-team-'))
const b = await chromium.launch({ executablePath: browserPath(), chromiumSandbox: true })
const tmp = createServer().listen(0, '127.0.0.1')
await once(tmp, 'listening')
const port = tmp.address().port
tmp.close()
const url = 'http://127.0.0.1:' + port
const app = spawn(
  process.execPath,
  [require.resolve('next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', String(port)],
  {
    stdio: 'inherit',
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      RDIF_MODE: 'account',
      RDIF_DATA_DIR: dir,
      RDIF_AI: 'demo',
      SUPABASE_URL: 'http://127.0.0.1:' + server.address().port,
      SUPABASE_PUBLISHABLE_KEY: 'test',
      OPENAI_API_KEY: '',
      OPENAI_BASE_URL: '',
      NEXT_TELEMETRY_DISABLED: '1',
    },
  },
)
try {
  for (let i = 0; i < 60; i++) {
    if (
      await fetch(url + '/api/health').then(
        (r) => r.ok,
        () => false,
      )
    )
      break
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  const btn = (page, name) => page.getByRole('button', { name, exact: true }).last()
  async function login(n) {
    const page = await b.newPage()
    page.setDefaultTimeout(10000)
    await page.goto(url)
    await page.locator('input[name=email]').fill(n + '@example.org')
    await page.locator('input[name=password]').fill('only-for-local-test')
    await page.locator('button.primary').click()
    return page
  }
  const p = await login('ana')
  await p.locator('input[name=name]').fill('Obra A')
  await btn(p, 'Crear obra').click()
  await btn(p, 'Equipo').click()
  await p.locator('dialog input[name=email]').fill('bea@example.org')
  await p.locator('dialog select[name=role]').selectOption('office')
  await p.locator('dialog input[name=canUpload]').uncheck()
  await btn(p, 'Agregar miembro').click()
  await p.getByText(/Invitaciones pendientes/).waitFor()
  const q = await login('bea')
  await btn(q, 'Documentación').click()
  await q.getByText('Aún no hay documentos').waitFor()
  assert.equal(await q.getByRole('button', { name: 'Equipo' }).count(), 0)
  assert.equal(await q.getByRole('button', { name: 'Cargar documentos' }).count(), 0)
  const r = await login('cata')
  await r.getByText('Acceso pendiente').waitFor()
  assert.equal(await r.locator('input[name=name]').count(), 0)
  await p.reload()
  await btn(p, 'Equipo').click()
  const toggle = p.getByLabel('Subir documentación · bea')
  const [response] = await Promise.all([
    p.waitForResponse((r) => r.url().endsWith('/api/work') && r.request().method() === 'POST'),
    toggle.click(),
  ])
  assert.equal(response.status(), 200)
  await p.locator('input[aria-label="Subir documentación · bea"]:checked').waitFor()
  await btn(q, 'Actualizar').click()
  await btn(q, 'Cargar documentos').click()
  await q.getByText(/Selecciona o arrastra/).waitFor()
  console.log('Primer acceso, alta pendiente, permisos, espera y carga autorizada verificados.')
} finally {
  const exit = once(app, 'exit')
  app.kill('SIGTERM')
  await b.close()
  server.close()
  await exit
  await rm(dir, { recursive: true, force: true })
}
