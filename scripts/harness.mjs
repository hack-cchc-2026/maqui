import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { browserPath } from './browser.mjs'

export async function harness(profile, { fixtures = false } = {}) {
  if (!['offline', 'luna', 'cloud'].includes(profile)) throw Error('Perfil de prueba desconocido')
  const local = profile !== 'cloud'
  if (profile !== 'offline') {
    for (const file of ['.env', '.env.local']) if (existsSync(file)) process.loadEnvFile(file)
  }
  const needs = profile === 'offline' ? [] : ['OPENAI_API_KEY', 'OPENAI_MODEL']
  if (!local)
    needs.push(
      'SUPABASE_PUBLISHABLE_KEY',
      'DATABASE_URL',
      'SUPABASE_URL',
      'RDIF_PROVISION_PROJECT',
      ...['FIELD', 'OFFICE', 'ADMIN'].flatMap((role) =>
        ['EMAIL', 'PASSWORD'].map((k) => 'RDIF_E2E_' + role + '_' + k),
      ),
    )
  const missing = needs.filter((k) => !process.env[k])
  if (missing.length) throw Error('Faltan ' + missing.join(', '))
  if (
    !local &&
    new URL(process.env.SUPABASE_URL).hostname !== process.env.RDIF_PROVISION_PROJECT + '.supabase.co'
  )
    throw Error('El destino no corresponde al proyecto de ensayo autorizado')
  const portFinder = createServer().listen(0, '127.0.0.1')
  await once(portFinder, 'listening')
  const port = portFinder.address().port
  portFinder.close()
  const url = 'http://127.0.0.1:' + port
  const name = 'test-' + randomUUID()
  const out = 'test-results/' + profile
  mkdirSync(out, { recursive: true })
  // Chromium y el servidor local solo heredan variables del sistema.
  const system =
    /^(PATH|HOME|LANG|LC_\w+|TZ|TMPDIR|TMP|TEMP|SYSTEMROOT|USERPROFILE|XDG_\w+|LD_LIBRARY_PATH|CHROME_DEVEL_SANDBOX)$/i
  const isolated = Object.fromEntries(Object.entries(process.env).filter(([key]) => system.test(key)))
  const serverEnv = { ...isolated, PORT: String(port) }
  if (profile !== 'offline') {
    for (const key of [...needs, 'OPENAI_BASE_URL'])
      if (!key.startsWith('RDIF_') && process.env[key]) serverEnv[key] = process.env[key]
  }
  if (local) {
    serverEnv.RDIF_TEST_NAME = name
    if (fixtures) serverEnv.RDIF_TEST_FIXTURES = '1'
  }
  const browser = await chromium.launch({
    headless: true,
    env: isolated,
    executablePath: browserPath(),
    chromiumSandbox: true,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  const errors = []
  let child
  async function launch() {
    const start = Date.now()
    child = spawn(process.execPath, ['scripts/run.mjs', profile], {
      env: serverEnv,
      stdio: 'inherit',
    })
    for (let n = 0; n < 100; n++) {
      if (child.exitCode !== null) throw Error('No arrancó el proceso de prueba')
      if (
        await fetch(url + '/api/health').then(
          (r) => r.ok,
          () => false,
        )
      ) {
        console.log('Servicio listo en', Date.now() - start, 'ms')
        return
      }
      await new Promise((r) => setTimeout(r, 150))
    }
    throw Error('El servicio no está disponible')
  }
  async function stop() {
    if (child && child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'exit')
      child.kill('SIGTERM')
      await closed
    }
  }
  async function page(mobile = false) {
    const ctx = await browser.newContext({
      locale: 'es-CL',
      timezoneId: 'America/Santiago',
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      hasTouch: mobile,
      isMobile: mobile,
      serviceWorkers: 'block',
    })
    await ctx.route('**/*', (route) => {
      const path = new URL(route.request().url())
      if (path.origin === url || ['blob:', 'data:'].includes(path.protocol)) return route.continue()
      errors.push('Solicitud externa del navegador bloqueada')
      return route.abort()
    })
    const p = await ctx.newPage()
    p.setDefaultTimeout(14000)
    p.on('pageerror', (e) => errors.push(e.name + ' ' + e.message.slice(0, 140)))
    await p.goto(url)
    return p
  }
  // Offline fixtures have no second reader. Seed the sample citations through
  // the normal save endpoint, without flagging the simulated finding as verified.
  async function createOpeningDraft(p) {
    assert(profile === 'offline' && fixtures)
    const endpoint = url + '/api/work'
    const ui = controls(p)
    const [response] = await Promise.all([
      p.waitForResponse(
        (res) =>
          res.url() === endpoint &&
          res.request().method() === 'POST' &&
          res.request().postDataJSON().action === 'create',
      ),
      ui.click('Crear RDI'),
    ])
    const w = await response.json()
    assert(w.mode === 'demo' && w.examples)
    const r = w.rdis.find((item) => item.id === w.focus)
    assert(r?.state === 'draft' && r.author.id === w.user.id)
    await ui.field('Asunto').waitFor()
    const f = w.issues.find((i) => i.id === r.issueId).finding
    assert.equal(f.outcome, 'new')
    const sources = f.sources.filter((s) => s.kind === 'used')
    assert.deepEqual(sources.map((s) => s.code).sort(), ['A-103', 'E-203'])
    const saved = await p.request.post(endpoint, {
      headers: { Origin: url },
      data: {
        action: 'save',
        userId: w.user.id,
        siteId: w.site.id,
        id: r.id,
        state: r.state,
        version: r.version,
        content: {
          ...r.content,
          subject: 'Ancho del vano V-01',
          question: f.question,
          background: f.summary,
          sources,
        },
      },
    })
    assert.equal(saved.status(), 200)
    await ui.click('Actualizar')
    await ui.see('Información actualizada')
    assert.equal(await p.locator('textarea[name=question]').inputValue(), f.question)
  }
  async function close() {
    await browser.close()
    await stop()
    if (local && !existsSync('.rdif-data/' + name + '.lock'))
      rmSync('.rdif-data/' + name, { recursive: true, force: true })
    assert.deepEqual(errors, [])
  }
  console.log('Chromium', browser.version(), profile)
  return { url, out, launch, stop, page, close, createOpeningDraft }
}
export function controls(p) {
  const btn = (name) => p.getByRole('button', { name, exact: typeof name === 'string' })
  const click = async (name) => btn(name).first().click()
  const see = async (text) =>
    p
      .getByText(text, { exact: typeof text === 'string' })
      .first()
      .waitFor()
  const profile = async (name) => {
    await click('Cambiar perfil')
    await p.locator('dialog button').filter({ hasText: name }).click()
    await p.locator('dialog').waitFor({ state: 'hidden' })
    await p.locator('header').getByText(name).waitFor({ state: 'attached' })
  }
  const sign = async () => {
    await click('Firmar RDI')
    await click('Confirmar firma')
    await p.locator('dialog').waitFor({ state: 'hidden' })
  }
  const field = (name) => p.getByLabel(name, { exact: true })
  const finish = async () => {
    await btn('Exportar PDF').waitFor()
    assert.equal(await btn(/^(Devolver a|Cerrar sin emitir|Descartar borrador)/).count(), 0)
    await click('Exportar PDF')
    const dialog = p.locator('dialog')
    const confirm = dialog.getByRole('button', { name: 'Confirmar emisión' })
    await confirm.waitFor()
    assert(await confirm.isDisabled())
    await dialog.getByRole('combobox', { name: /Prioridad/ }).selectOption('Media')
    assert(await confirm.isDisabled())
    await dialog.getByLabel(/Fecha requerida de respuesta/).fill('2027-02-20')
    assert(await confirm.isEnabled())
    await confirm.click()
    await p.locator('dialog canvas').first().waitFor({ state: 'visible' })
    await click('Cerrar')
  }
  return { btn, click, see, profile, sign, field, finish }
}
