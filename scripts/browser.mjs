import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { spawnSync } from 'node:child_process'
export function browserPath() {
  if (process.env.RDIF_CHROMIUM) return process.env.RDIF_CHROMIUM
  for (const exe of ['chromium', 'chromium-browser', 'google-chrome']) {
    const r = spawnSync('which', [exe], { encoding: 'utf8' })
    if (r.status === 0) return r.stdout.trim()
  }
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), '.cache', 'ms-playwright')
  if (existsSync(cache))
    for (const dir of readdirSync(cache)
      .filter((x) => /^chromium-\d+$/.test(x))
      .sort()
      .reverse()) {
      for (const name of ['chrome-linux64', 'chrome-linux']) {
        const file = join(cache, dir, name, 'chrome')
        if (existsSync(file)) return file
      }
    }
}
