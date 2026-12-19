// Pruebas operativas con carpetas temporales, sin inferencia ni datos de la obra local.
import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'

const root = '.rdif-data'
const name = 'test-' + randomUUID()
const stub = {
  OPENAI_API_KEY: 'test-offline',
  OPENAI_MODEL: 'gpt-6-luna',
  OPENAI_BASE_URL: 'http://127.0.0.1:1/v1',
  SUPABASE_PUBLISHABLE_KEY: 'test',
  SUPABASE_URL: 'https://example.invalid',
  DATABASE_URL: 'postgres://rdif_app@127.0.0.1:1/invalid',
}
const env = {
  ...process.env,
  ...stub,
  RDIF_AI: 'demo',
  RDIF_MODE: 'demo',
  RDIF_TEST_NAME: '',
  RDIF_TEST_FIXTURES: '',
  RDIF_DATA_DIR: '',
  RDIF_DEV_PROFILE: 'offline',
}
const args = (profile) => [resolve('scripts/run.mjs'), profile]
function check(profile, ok, extra = {}, cwd) {
  const result = spawnSync(process.execPath, args(profile), {
    cwd,
    env: { ...env, ...extra },
    timeout: 3500,
    encoding: 'utf8',
  })
  assert.equal(result.status, ok ? 0 : 1, profile + ' ' + result.stderr)
  return result.stdout + result.stderr
}
function checkReset() {
  // El comando de archivo solo admite el directorio local de su carpeta de trabajo.
  const cwd = mkdtempSync(join(tmpdir(), 'rdif-reset-'))
  const data = join(cwd, root)
  const dir = join(data, 'local')
  const marker = join(dir, '.rdif-v21')
  const reset = (ok, extra) => check('reset', ok, extra, cwd)
  try {
    assert.match(reset(false), /No hay datos locales/)
    mkdirSync(join(dir, 'pg'), { recursive: true })
    assert.match(reset(false), /marca válida/)
    writeFileSync(marker, 'RDI Facil · ' + name + ' v2.1\n')
    assert.match(reset(false), /marca válida/)
    writeFileSync(marker, 'RDI Facil · local v2.1\n')
    assert.match(reset(false, { RDIF_DATA_DIR: '/' }), /carpeta predeterminada/)
    assert.match(reset(false, { RDIF_MODE: 'supabase' }), /carpeta predeterminada/)
    assert.match(reset(false, { RDIF_TEST_NAME: name }), /bases de prueba/)
    assert.match(reset(false, { RDIF_TEST_NAME: '../local' }), /Nombre de prueba/)
    writeFileSync(dir + '.lock', String(process.pid))
    assert.match(reset(false), /bloqueada/)
    unlinkSync(dir + '.lock')
    assert(existsSync(join(dir, 'pg')))
    assert.match(reset(true), /sin datos de ejemplo/)
    assert.deepEqual(readdirSync(dir), ['.rdif-v21'])
    const archived = readdirSync(data).filter((file) => file.startsWith('local-'))
    assert.equal(archived.length, 1)
    assert(existsSync(join(data, archived[0], 'pg')))
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}
let app
async function stop() {
  if (!app || app.exitCode !== null) return
  const done = once(app, 'exit')
  app.kill('SIGTERM')
  await done
}
async function freePort() {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = String(server.address().port)
  await new Promise((done) => server.close(done))
  return port
}
async function launch(profile) {
  const PORT = await freePort()
  const url = 'http://127.0.0.1:' + PORT + '/api/'
  const production = profile === 'production'
  const opts =
    production || profile === 'cloud'
      ? { RDIF_MODE: 'supabase', RDIF_AI: 'openai' }
      : { RDIF_TEST_NAME: name }
  app = spawn(process.execPath, args(profile), { env: { ...env, ...opts, PORT }, stdio: 'inherit' })
  for (let i = 0; i < 100; i++) {
    assert.equal(app.exitCode, null)
    if (
      await fetch(url + 'health').then(
        (r) => r.ok,
        () => false,
      )
    ) {
      const res = await fetch(url + 'work')
      if (production || profile === 'cloud') assert.equal(res.status, 401)
      else {
        assert.equal(res.status, 200)
        const workspace = await res.json()
        assert.equal(workspace.ai, profile === 'luna' ? 'openai' : 'demo')
        assert.equal(workspace.mode, 'demo')
        assert.equal(workspace.needsSite, true)
        assert(!('site' in workspace))
      }
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  throw Error('No se pudo abrir el piloto de prueba')
}
try {
  check('production', false)
  checkReset()
  assert.match(check('production', false, { RDIF_TEST_NAME: name }), /bases de prueba/)
  if (process.argv.includes('--dev')) {
    await launch('dev')
    await stop()
  }
  await launch('luna')
  assert.match(check('offline', false, { PORT: await freePort(), RDIF_TEST_NAME: name }), /bloqueada/)
  const start = Date.now()
  await stop()
  await launch('offline')
  console.log(
    'Cambio de PGlite con Luna sin inferencia a modo sin conexión, hasta solicitar la primera obra',
    Date.now() - start,
    'ms',
  )
  await stop()
  assert(existsSync(join(root, name, 'pg')))
  await launch('cloud')
  await stop()
  await launch('production')
  console.log(
    'Comprobados bloqueo, archivo, perfiles, rechazo de ensayo público, PORT y salud con servicios externos sustituidos.',
  )
} finally {
  await stop()
  if (!existsSync(join(root, name + '.lock'))) rmSync(join(root, name), { recursive: true, force: true })
}
