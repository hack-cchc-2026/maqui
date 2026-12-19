/**
 * Alta aislada del piloto. Ejecutar fuera del servidor web con un gestor de secretos.
 * Requiere el esquema ya migrado. No imprime sesiones, URL, correos ni excepciones del proveedor.
 */
import postgres from 'postgres'
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import type { Role } from '../lib/types'
import { cloudQuery } from '../server/db'
import { seed } from '../server/seed'

let stage = 'validación de variables y destino'
async function provision() {
  const required = [
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'DATABASE_ADMIN_URL',
    'RDIF_PROVISION_PROJECT',
  ]
  const roles = ['field', 'office', 'admin'] as const
  const credentials = roles.map((role) => {
    const prefix = 'RDIF_E2E_' + role.toUpperCase()
    const [email, password] = [prefix + '_EMAIL', prefix + '_PASSWORD']
    required.push(email, password)
    return { role, email: process.env[email]!, password: process.env[password]! }
  })
  const missing = required.filter((k) => !process.env[k])
  if (missing.length) {
    console.error('Faltan', missing.join(', '))
    process.exitCode = 1
    return
  }
  for (const { email, password } of credentials) {
    z.email().parse(email)
    z.string().min(16).parse(password)
  }
  if (new Set(credentials.map((c) => c.email.toLowerCase())).size !== 3) throw Error()
  const ref = z
    .string()
    .regex(/^[a-z0-9]{15,32}$/)
    .parse(process.env.RDIF_PROVISION_PROJECT)
  const url = process.env.SUPABASE_URL!
  const dbURL = new URL(process.env.DATABASE_ADMIN_URL!)
  const direct = dbURL.hostname === 'db.' + ref + '.supabase.co' && dbURL.username === 'postgres'
  const pool = dbURL.hostname.endsWith('.pooler.supabase.com') && dbURL.username === 'postgres.' + ref
  if (
    url !== 'https://' + ref + '.supabase.co' ||
    (!direct && !pool) ||
    !['postgres:', 'postgresql:'].includes(dbURL.protocol)
  )
    throw Error()
  const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })
  const sql = postgres(dbURL.href, {
    ssl: true,
    max: 1,
    prepare: false,
    onnotice: () => {},
    connect_timeout: 10,
  })
  try {
    stage = 'verificación del esquema vacío y bucket privado'
    const ready = await sql`select exists(select from rdif.sites) as used,exists(
      select from storage.buckets where id='rdif-private' and not public) as private`
    if (ready[0].used || !ready[0].private) throw Error()
    const ids = {} as Record<Role, string>
    for (const { role, email, password } of credentials) {
      stage = 'alta de la cuenta de ensayo ' + role
      const marker = 'rdif-2.1-' + role
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        app_metadata: { rdif_seed: marker },
      })
      if (error) {
        // Solo se recuperan cuentas de este script tras un alta interrumpida.
        const temp = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
          auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
        })
        const existing = await temp.auth.signInWithPassword({ email, password })
        if (existing.data.user?.app_metadata.rdif_seed !== marker) throw Error()
        ids[role] = existing.data.user.id
        await temp.auth.signOut({ scope: 'local' })
      } else ids[role] = data.user.id
    }
    stage = 'carga transaccional de obras y muestras'
    await sql.begin(async (tx) => {
      const q = cloudQuery(tx)
      await q('lock table rdif.sites in exclusive mode')
      if ((await q('select id from rdif.sites limit 1')).length) throw Error()
      await seed(q, admin, ids)
    })
    console.log('Ensayo preparado. Comprueba los permisos desde tres sesiones independientes.')
  } finally {
    await sql.end({ timeout: 5 })
  }
}
provision().catch(() => {
  console.error('Se interrumpió el paso de ' + stage + '. Consulta docs/cloud.md.')
  process.exitCode = 1
})
