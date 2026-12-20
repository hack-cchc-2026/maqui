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
const accounts = new Map()
const refresh = new Map()
let rotations = 0
const server = createServer(async (req, res) => {
  let s = ''
  for await (const chunk of req) s += chunk
  const data = JSON.parse(s || '{}')
  res.setHeader('Content-Type', 'application/json')
  if (req.url.includes('token')) {
    const rotating = req.url.includes('grant_type=refresh_token')
    const user = rotating
      ? refresh.get(data.refresh_token)
      : {
          id: accounts.get(data.email) ?? crypto.randomUUID(),
          email: data.email,
          email_confirmed_at: new Date().toISOString(),
          user_metadata: { full_name: data.email.split('@')[0] },
          aud: 'authenticated',
          app_metadata: {},
        }
    if (!user) {
      res.writeHead(400)
      return res.end(JSON.stringify({ message: 'Sesión revocada' }))
    }
    accounts.set(user.email, user.id)
    if (rotating) {
      rotations++
      refresh.delete(data.refresh_token)
    }
    const access = crypto.randomUUID(),
      replacement = crypto.randomUUID()
    refresh.set(replacement, user)
    // Reject the first credential as already expired. Only a real exchange
    // with the test auth server can open Ana's workspace.
    const expired = !rotating && data.email === 'ana@example.org'
    if (!expired) users.set(access, user)
    res.end(
      JSON.stringify({
        user,
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + (expired ? -1 : 3600),
        token_type: 'bearer',
        access_token: access,
        refresh_token: replacement,
      }),
    )
  } else if (req.url.includes('/logout')) {
    res.writeHead(204)
    res.end()
  } else {
    const user = users.get(req.headers.authorization?.slice(7))
    if (!user) res.writeHead(401)
    res.end(JSON.stringify(user || { message: 'Sesión vencida' }))
  }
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
      RDIF_INSPECTOR_PORT: String(port),
      RDIF_SIGNATURE_EMAIL: '0',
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
  async function login(n, link = url) {
    const context = await b.newContext()
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    await page.goto(link)
    await page.locator('input[name=email]').fill(n + '@example.org')
    await page.locator('input[name=password]').fill('only-for-local-test')
    await page.locator('button.primary').click()
    return page
  }
  const p = await login('ana')
  await p.locator('input[name=name]').fill('Obra A')
  const [opened] = await Promise.all([
    p.waitForResponse((r) => r.url().endsWith('/api/work') && r.request().method() === 'POST'),
    btn(p, 'Crear obra').click(),
  ])
  assert.equal(opened.status(), 200)
  assert.ok((await opened.headerValues('set-cookie')).some((c) => c.startsWith('rdif-session=')))
  assert.equal(rotations, 1)
  const cookies = await p.context().cookies(url + '/api/work')
  const session = cookies.find((c) => c.name === 'rdif-session')
  assert.ok(session?.httpOnly && session.sameSite === 'Strict' && session.path === '/api')
  assert.ok(session.expires > Date.now() / 1000 + 29 * 86400)
  assert.ok(!users.has(session.value) && !refresh.has(session.value))
  assert.ok(cookies.some((c) => c.name === 'rdif-site'))
  const other = await p.context().newPage()
  await other.goto(url)
  await btn(other, 'Mi cuenta').waitFor({ timeout: 8000 })
  assert.equal(await btn(other, 'Equipo').count(), 0)
  await other.close()
  await btn(p, 'Mi cuenta').click()
  await p.locator('dialog input[name=email]').fill('bea@example.org')
  await p.locator('dialog select[name=role]').selectOption('office')
  await p.locator('dialog input[name=canUpload]').uncheck()
  await btn(p, 'Agregar miembro').click()
  await p.getByText(/Invitaciones pendientes/).waitFor()
  const taskLink = url + '/?tareas=' + encodeURIComponent(cookies.find((c) => c.name === 'rdif-site').value)
  const q = await login('bea', taskLink)
  await q.getByRole('heading', { name: 'Mis tareas', exact: true }).waitFor({ timeout: 10000 })
  assert.equal(q.url(), url + '/')
  await btn(q, 'Documentación').click()
  await q.getByText('Aún no hay documentos').waitFor()
  assert.equal(await q.getByRole('button', { name: 'Equipo' }).count(), 0)
  assert.equal(await q.getByRole('button', { name: 'Cargar documentos' }).count(), 0)
  const r = await login('cata')
  await r.getByText('Acceso pendiente').waitFor()
  assert.equal(await r.locator('input[name=name]').count(), 0)
  await p.reload()
  await btn(p, 'Mi cuenta').click()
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
  assert.equal(rotations, 1)
  // Prepare a signed draft with the local provider. No notifications leave this test.
  const work = async (page, data) => {
    const res = await page.request.post(url + '/api/work', { headers: { Origin: url }, data })
    assert.equal(res.status(), 200, data.action)
    return res.json()
  }
  const admin = await (await p.request.get(url + '/api/work')).json()
  await work(p, {
    action: 'assignMember',
    userId: admin.user.id,
    siteId: admin.site.id,
    email: 'cata@example.org',
    role: 'field',
  })
  await r.reload()
  await btn(r, 'Mi cuenta').waitFor()
  const field = await (await r.request.get(url + '/api/work')).json()
  const auth = { siteId: field.site.id, userId: field.user.id }
  const split = await work(r, {
    ...auth,
    action: 'split',
    text: 'Se debe confirmar la altura del muro.',
    requestId: crypto.randomUUID(),
  })
  const draft = (await work(r, { ...auth, action: 'create', id: split.ids[0] })).rdis[0]
  const ref = (r) => ({ id: r.id, state: r.state, version: r.version })
  const subject = 'Altura del muro norte'
  const saved = (
    await work(r, {
      ...auth,
      ...ref(draft),
      action: 'save',
      content: { ...draft.content, subject: 'Altura del muro', question: '¿Qué altura corresponde?' },
    })
  ).rdis[0]
  const received = (await work(r, { ...auth, ...ref(saved), action: 'sign' })).rdis[0]
  assert.equal(received.state, 'office')
  const officeLink = taskLink + '&rdi=' + received.id + '&v=' + received.version + '&etapa=office'
  await q.setViewportSize({ width: 390, height: 844 })
  await q.goto(officeLink)
  await btn(q, 'Editar').click()
  await q.locator('input[name=subject]').fill(subject)
  await btn(q, 'Firmar RDI').click()
  await q
    .locator('dialog h3')
    .filter({ hasText: subject + ' · v' + (received.version + 1) })
    .waitFor()
  const pending = (await (await q.request.get(url + '/api/work')).json()).rdis[0]
  assert.equal(pending.state, 'office')
  assert.deepEqual(pending.signatures, received.signatures)
  await btn(q, 'Confirmar firma').click()
  await q.locator('dialog').waitFor({ state: 'hidden' })
  const signed = (await (await q.request.get(url + '/api/work')).json()).rdis[0]
  assert.deepEqual(
    signed.signatures.map((s) => [s.by.role, s.version]),
    [
      ['field', received.version],
      ['office', received.version + 1],
    ],
  )
  console.log('Edición móvil de Oficina y firmas por versión verificadas.')
  assert.equal(signed.state, 'admin')
  const link = taskLink + '&rdi=' + signed.id + '&v=' + signed.version + '&etapa=admin'
  await q.goto(link)
  await q
    .getByRole('alert')
    .getByText(/ya no está pendiente/)
    .waitFor()
  assert.equal(await btn(q, 'Firmar RDI').count(), 0)
  const inspect = (page, siteId, table, options = {}, extra = {}) =>
    page.request.post(url + '/api/inspector', {
      headers: { Origin: url, 'Sec-Fetch-Site': 'same-origin', ...extra },
      data: { siteId, table, ...options },
    })
  const siteId = auth.siteId
  assert.equal((await inspect(q, siteId, 'issues')).status(), 403)
  assert.equal((await inspect(r, siteId, 'members')).status(), 403)
  assert.equal((await inspect(p, siteId, 'members', {}, { 'CF-Connecting-IP': '192.0.2.31' })).status(), 403)
  assert.equal((await inspect(p, siteId, 'members', {}, { 'X-Forwarded-For': '192.0.2.31' })).status(), 403)
  assert.equal((await inspect(p, siteId, 'members', {}, { Origin: 'https://rdi.example.org' })).status(), 403)
  assert.equal((await inspect(p, 'other', 'issues')).status(), 403)
  assert.equal((await inspect(p, siteId, 'sessions')).status(), 422)
  assert.equal((await inspect(p, siteId, 'members', { sql: 'select 1' })).status(), 422)
  assert.equal((await inspect(p, siteId, 'members', { sort: 99 })).status(), 422)
  assert.equal((await p.request.get(url + '/api/inspector')).status(), 405)
  for (const table of ['revisions', 'issues', 'rdis', 'versions', 'evidence', 'usage', 'members', 'events']) {
    const response = await inspect(p, siteId, table)
    assert.equal(response.status(), 200, table)
    assert.match(response.headers()['cache-control'], /no-store/)
    const data = await response.json()
    assert.equal(data.counts[table], data.total)
    assert.doesNotMatch(JSON.stringify(data), /sealed|refresh_token|digest|only-for-local-test/i)
  }
  assert.equal(
    (await (await inspect(p, siteId, 'members', { filter: 'Jefe de terreno', search: 'cata' })).json()).total,
    1,
  )
  assert.equal((await (await inspect(p, siteId, 'members', { search: '%' })).json()).total, 0)
  await btn(p, 'Base de datos').click()
  const manager = p.getByRole('dialog', { name: 'Base de datos' })
  await manager.getByText('Sin registros en esta vista').waitFor()
  await btn(manager, 'RDI').click()
  await manager.getByRole('table').getByText(subject).click()
  await manager
    .getByRole('complementary', { name: 'Detalle del registro' })
    .getByText('¿Qué altura corresponde?')
    .waitFor()
  await btn(manager, 'Cerrar detalle').click()
  await btn(manager, 'Equipo').click()
  await manager.getByRole('table').getByText('bea@example.org').waitFor()
  await manager.getByLabel('Buscar en la tabla').fill('cata')
  await manager.getByText('1–1 de 1').waitFor()
  await manager.getByLabel('Buscar en la tabla').fill('')
  await manager.getByText('1–3 de 3').waitFor()
  await btn(manager, 'Nombre').click()
  await manager.getByRole('columnheader', { name: 'Nombre' }).waitFor()
  await p.setViewportSize({ width: 390, height: 844 })
  await btn(manager, 'Actividad').click()
  await manager.getByRole('table').getByText('Firma', { exact: true }).first().click()
  await btn(manager, 'Cerrar detalle').click()
  await p.setViewportSize({ width: 1366, height: 768 })
  console.log('Base de datos local, ocho vistas, filtros, roles y aislamiento de red verificados.')
  await btn(p, 'Cerrar').click()
  await btn(p, 'Mi cuenta').click()
  await btn(p, 'Cerrar sesión').click()
  await p.locator('input[name=email]').waitFor()
  await p.reload()
  await p.locator('input[name=email]').waitFor()
  assert(!(await p.context().cookies(url + '/api/work')).some((c) => c.name === 'rdif-session'))
  assert.equal((await inspect(p, siteId, 'members')).status(), 401)
  const reviewer = await login('ana', link)
  await reviewer.setViewportSize({ width: 390, height: 844 })
  const verifyEditor = async () => {
    await btn(reviewer, 'Firmar RDI').waitFor()
    assert.equal(await reviewer.locator('input[name=subject]').inputValue(), subject)
    assert.equal(await reviewer.locator('dialog[open]').count(), 0)
    assert.equal(reviewer.url(), url + '/')
  }
  await verifyEditor()
  const second = await work(reviewer, { action: 'newSite', name: 'Obra B' })
  assert.notEqual(second.site.id, auth.siteId)
  const newData = await (await inspect(reviewer, second.site.id, 'issues')).json()
  assert.equal(newData.total, 0)
  assert.equal((await inspect(reviewer, siteId, 'issues')).status(), 403)
  await reviewer.setViewportSize({ width: 1366, height: 768 })
  await reviewer.goto(link)
  await verifyEditor()
  const current = await (await reviewer.request.get(url + '/api/work')).json()
  assert.equal(current.site.id, auth.siteId)
  assert.equal(current.rdis[0].state, 'admin')
  await work(reviewer, { action: 'sign', userId: current.user.id, siteId: current.site.id, ...ref(signed) })
  await reviewer.goto(link)
  await reviewer
    .getByRole('alert')
    .getByText(/ya no está pendiente/)
    .waitFor()
  assert.equal(await btn(reviewer, 'Firmar RDI').count(), 0)
  console.log('Enlace de firma tras iniciar sesión, cambio de obra, rol y aviso ya atendido verificados.')
  const adminAuth = { siteId, userId: current.user.id }
  const observation = await work(reviewer, {
    ...adminAuth,
    action: 'split',
    requestId: crypto.randomUUID(),
    text: 'Revisar el ancho del portón.',
  })
  const direct = await work(reviewer, {
    ...adminAuth,
    action: 'create',
    id: observation.ids[0],
    forward: true,
  })
  const referred = direct.rdis.find((item) => item.id === direct.focus)
  const taskUrl = (item) =>
    taskLink +
    '&rdi=' +
    item.id +
    '&v=' +
    item.version +
    '&etapa=' +
    item.state +
    '&evento=' +
    (item.events.length - 1)
  await q.goto(taskUrl(referred))
  await btn(q, 'Devolver al autor').waitFor()
  assert.equal(q.url(), url + '/')
  const office = (await (await q.request.get(url + '/api/work')).json()).user
  const correction = 'Completar el ancho del portón.'
  const sentBack = await work(q, {
    siteId,
    userId: office.id,
    ...ref(referred),
    action: 'return',
    reason: correction,
  })
  const returned = sentBack.rdis.find((item) => item.id === referred.id)
  assert.equal(returned.state, 'returned')
  await reviewer.goto(taskUrl(returned))
  await reviewer.getByText(correction, { exact: false }).first().waitFor()
  await btn(reviewer, 'Derivar a Oficina Técnica').waitFor()
  assert.equal(reviewer.url(), url + '/')
  await q.goto(taskUrl(returned))
  await q
    .getByRole('alert')
    .getByText(/ya no está pendiente/)
    .waitFor()
  console.log(
    'Derivación a Oficina, apertura de la devolución por el autor y rechazo para otro usuario verificados.',
  )
  console.log('Renovación, sesión compartida y cierre verificados.')
  console.log('Primer acceso, alta pendiente, permisos, espera y carga autorizada verificados.')
} finally {
  const exit = once(app, 'exit')
  app.kill('SIGTERM')
  await b.close()
  server.close()
  await exit
  await rm(dir, { recursive: true, force: true })
}
