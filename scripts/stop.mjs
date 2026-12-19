import { readFileSync, existsSync, realpathSync, lstatSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const lock = resolve('.rdif-data/' + (process.argv.includes('--account') ? 'accounts' : 'local') + '.lock')
function stop() {
  if (!existsSync(lock)) {
    console.log('No hay una instancia local activa en este proyecto.')
    return
  }
  if (process.platform !== 'linux' || realpathSync(lock) !== lock || !lstatSync(lock).isFile()) throw Error()
  const pid = Number(readFileSync(lock, 'utf8'))
  if (!Number.isSafeInteger(pid) || pid <= 1) throw Error()
  const proc = '/proc/' + pid
  const argv = readFileSync(proc + '/cmdline', 'utf8').split('\0')
  const sameProject = realpathSync(proc + '/cwd') === realpathSync('.')
  if (
    !sameProject ||
    resolve(argv[1]) !== resolve('scripts/run.mjs') ||
    !['luna', 'offline', 'dev', 'account'].includes(argv[2])
  )
    throw Error()
  process.kill(pid, 'SIGTERM')
}
try {
  stop()
  for (let i = 0; i < 200 && existsSync(lock); i++) await wait(100)
  if (existsSync(lock)) throw Error()
  console.log('Carpeta de datos locales disponible.')
} catch {
  console.error(
    'No se pudo comprobar o detener la instancia. Revisa tu terminal y AGENTS.md. Se conservó el bloqueo si aún existe.',
  )
  process.exitCode = 1
}
