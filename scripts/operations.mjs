// Pruebas operativas. Nunca toma la carpeta de demostración ni solicita inferencia.
import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { readdirSync, rmSync, existsSync } from 'node:fs'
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
  RDIF_TEST_NAME: name,
  RDIF_DATA_DIR: '',
  RDIF_DEV_PROFILE: 'offline',
}
const args = (profile) => ['scripts/run.mjs', profile]
function check(profile, ok, extra = {}) {
  const result = spawnSync(process.execPath, args(profile), {
    env: { ...env, ...extra },
    timeout: 3500,
    encoding: 'utf8',
  })
  assert.equal(result.status, ok ? 0 : 1, profile + ' ' + result.stderr)
  return result.stdout + result.stderr
}
let app
async function stop() {
  if (!app || app.exitCode !== null) return
  const done = once(app, 'exit')
  app.kill('SIGTERM')
  await done
}
async function launch(profile) {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const PORT = String(server.address().port)
  server.close()
  const url = 'http://127.0.0.1:' + PORT + '/api/'
  const production = profile === 'production'
  const opts = production ? { RDIF_MODE: 'supabase', RDIF_AI: 'openai' } : {}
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
        assert.equal(workspace.rdis.length, 2)
      }
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  throw Error('No se pudo abrir el piloto de prueba')
}
try {
  check('production', false)
  check('reset', false)
  check('reset', false, { RDIF_DATA_DIR: '/' })
  check('reset', false, { RDIF_MODE: 'supabase' })
  if (process.argv.includes('--dev')) {
    await launch('dev')
    await stop()
  }
  await launch('luna')
  assert.match(check('offline', false, { PORT: '3249' }), /bloqueada/)
  assert.match(check('reset', false), /bloqueada/)
  const start = Date.now()
  await stop()
  await launch('offline')
  console.log(
    'Cambio de proceso PGlite Luna sin inferencia → offline, hasta obtener la obra',
    Date.now() - start,
    'ms',
  )
  await stop()
  check('reset', true)
  assert(
    readdirSync(root).some((file) => file.startsWith(name + '-') && existsSync(root + '/' + file + '/pg')),
  )
  await launch('offline')
  await stop()
  await launch('cloud')
  await stop()
  await launch('production')
  console.log(
    'Comprobados bloqueo, archivo, perfiles, rechazo de ensayo público, PORT y salud con servicios externos sustituidos.',
  )
} finally {
  await stop()
  if (existsSync(root) && !existsSync(root + '/' + name + '.lock')) {
    for (const file of readdirSync(root))
      if (file === name || file.startsWith(name + '-'))
        rmSync(root + '/' + file, { recursive: true, force: true })
  }
}
