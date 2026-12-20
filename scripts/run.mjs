import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync,
  lstatSync,
  realpathSync,
} from 'node:fs'
import { resolve, join } from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:net'
import { browserPath } from './browser.mjs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const env = process.env
const command = process.argv[2]
// Solo el ejecutor de pruebas puede pedir una base temporal y cargar ejemplos.
const testName = env.RDIF_TEST_NAME
const fixtures = testName && env.RDIF_TEST_FIXTURES === '1'
if (!testName) {
  if (existsSync('.env')) process.loadEnvFile('.env')
  if (existsSync('.env.local')) process.loadEnvFile('.env.local')
  if (env.RDIF_TEST_NAME) fail('No configures RDIF_TEST_NAME en los archivos de entorno.')
}
env.RDIF_TEST_FIXTURES = '0'
if (testName && !/^test-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(testName))
  fail('Nombre de prueba no permitido.')
if (testName && !['dev', 'offline', 'luna'].includes(command))
  fail('Las bases de prueba solo se admiten al iniciar un servidor local.')
const host = command === 'production' ? '0.0.0.0' : '127.0.0.1'
const port = Number(env.PORT || 3241)
const root = resolve('.rdif-data')
const profile =
  command === 'production' ? 'cloud' : command === 'dev' ? env.RDIF_DEV_PROFILE || 'account' : command
const account = profile === 'account'
const label = testName || (account ? 'accounts' : 'local')
const dir = join(root, label)
const mark = join(dir, '.rdif-v21')
const marker = 'RDI Facil · ' + label + ' v2.1\n'
const lock = join(root, label + '.lock')
const cloud = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'DATABASE_URL']
const ai = ['OPENAI_API_KEY', 'OPENAI_MODEL']
const missing = (names) => names.filter((n) => !env[n]?.trim())
function fail(message) {
  console.error(message)
  process.exit(1)
}
async function available() {
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail('PORT inválido')
  return new Promise((resolve) => {
    const s = createServer()
    s.once('error', () => resolve(false))
    s.listen(port, host, () => s.close(() => resolve(true)))
  })
}
function checkDirectory(path) {
  if (!lstatSync(path).isDirectory() || realpathSync(path) !== path)
    fail('Ruta de datos ambigua. Operación cancelada.')
}
function acquire() {
  mkdirSync(root, { mode: 0o700, recursive: true })
  checkDirectory(root)
  try {
    writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 })
  } catch {
    fail('La carpeta está bloqueada. Detén la instancia propia antes de continuar. Consulta AGENTS.md.')
  }
  process.on('exit', () => {
    if (readFileSync(lock, 'utf8') === String(process.pid)) unlinkSync(lock)
  })
  if (existsSync(dir)) {
    checkDirectory(dir)
    if (!existsSync(mark) || !lstatSync(mark).isFile() || readFileSync(mark, 'utf8') !== marker)
      fail('La carpeta de datos no tiene una marca válida. No se modificó.')
  } else if (command === 'reset') fail('No hay datos locales que archivar.')
  if (command === 'reset') {
    const archive = dir + '-' + new Date().toISOString().replaceAll(':', '-')
    if (lstatSync(archive, { throwIfNoEntry: false })) fail('El archivo de respaldo ya existe.')
    renameSync(dir, archive)
    console.log('Datos locales archivados en', archive)
  }
  if (!existsSync(dir)) {
    mkdirSync(dir, { mode: 0o700 })
    writeFileSync(mark, marker, { flag: 'wx', mode: 0o600 })
  }
}
if (command === 'doctor') {
  console.log('RDI Facil ·', process.platform, process.arch, '· Node', process.version)
  for (const [exe, opt] of [
    ['npm', '--version'],
    ['git', '--version'],
    [browserPath() || 'chromium', '--version'],
    ['pdfinfo', '-v'],
    ['pdftotext', '-v'],
  ]) {
    const r = spawnSync(exe, [opt], { encoding: 'utf8' })
    console.log(exe, r.status === 0 ? (r.stdout || r.stderr).split('\n')[0] : 'no disponible')
  }
  const bytes = require('@napi-rs/canvas').createCanvas(64, 64).toBuffer('image/png')
  console.log('Render PNG 64 × 64 ·', bytes.length, 'bytes')
  console.log(
    'Datos',
    dir,
    existsSync(mark) ? 'inicializados' : 'sin inicializar',
    existsSync(lock) ? '· ocupados' : '',
  )
  console.log('Puerto', port, (await available()) ? 'libre' : 'ocupado o inaccesible')
  for (const [name, vars] of [
    ['Luna', ai],
    ['Supabase', cloud],
  ])
    console.log(
      name,
      missing(vars).length ? 'faltan ' + missing(vars).join(', ') : 'configurado, sin comprobar la red',
    )
  if (process.versions.node.split('.')[0] !== '24') fail('Se requiere Node 24')
  process.exit(0)
}
if (command === 'reset') {
  if ((env.RDIF_MODE && env.RDIF_MODE !== 'demo') || env.RDIF_DATA_DIR)
    fail('Solo se puede archivar la carpeta predeterminada .rdif-data/local.')
  acquire()
  console.log(
    'La carpeta local quedó vacía. En el próximo acceso podrás crear una obra sin datos de ejemplo.',
  )
  process.exit(0)
}
if (command === 'production' && (env.RDIF_MODE !== 'supabase' || env.RDIF_AI !== 'openai'))
  fail('Producción requiere RDIF_MODE=supabase y RDIF_AI=openai. Ensayo denegado.')
if (!['luna', 'offline', 'cloud', 'account'].includes(profile)) fail('Perfil desconocido.')
const local = profile !== 'cloud'
if (testName && !local) fail('No se admiten bases de prueba locales en Supabase.')
const simulated = profile === 'offline'
const absent = missing([...(account ? cloud.slice(0, 2) : local ? [] : cloud), ...(simulated ? [] : ai)])
if (absent.length) fail('Configuración incompleta. Faltan ' + absent.join(', '))
if (!(await available())) fail('Puerto ocupado o inaccesible. Indica otro mediante PORT.')
if (command === 'dev') await import('./assets.mjs')
else if (!existsSync('.next/BUILD_ID') || !existsSync('public/pdf.worker.min.mjs'))
  fail('Ejecuta npm run build antes de iniciar.')
env.RDIF_MODE = account ? 'account' : local ? 'demo' : 'supabase'
env.RDIF_INSPECTOR_PORT = account && local && env.RDIF_LOCAL_INSPECTOR === '1' ? String(port) : ''
env.RDIF_AI = simulated ? 'demo' : 'openai'
env.NEXT_TELEMETRY_DISABLED = '1'
// El servidor no usa las cuentas de prueba ni las credenciales de aprovisionamiento.
env.SUPABASE_SERVICE_ROLE_KEY = ''
env.DATABASE_ADMIN_URL = ''
for (const role of ['FIELD', 'OFFICE', 'ADMIN']) {
  env['RDIF_E2E_' + role + '_EMAIL'] = ''
  env['RDIF_E2E_' + role + '_PASSWORD'] = ''
}
if (local) {
  acquire()
  if (fixtures) env.RDIF_TEST_FIXTURES = '1'
  env.RDIF_DATA_DIR = dir
  env.DATABASE_URL = ''
  if (!account) for (const key of cloud) env[key] = ''
}
if (simulated) {
  for (const key of [...ai, 'OPENAI_BASE_URL']) env[key] = ''
  env.NODE_OPTIONS = (env.NODE_OPTIONS || '') + ' --require="./scripts/offline.cjs"'
}
console.log(
  'RDI Facil ·',
  account ? 'Supabase Auth · PGlite local' : local ? 'PGlite local' : 'Supabase Cloud',
  '·',
  simulated ? (fixtures ? 'IA simulada' : 'Sin IA') : env.OPENAI_MODEL,
  '· http://' + host + ':' + port,
)
console.log('Las bases local y compartida son independientes. No se sincronizan los borradores.')
const args = command === 'dev' ? ['dev', '--webpack'] : ['start']
const child = spawn(
  process.execPath,
  [require.resolve('next/dist/bin/next'), ...args, '-H', host, '-p', String(port)],
  { env, stdio: 'inherit' },
)
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => child.kill(sig))
child.once('exit', (code) => process.exit(code ?? 0))
