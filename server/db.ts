import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import type { PGlite, Transaction } from '@electric-sql/pglite'
import type { SupabaseClient } from '@supabase/supabase-js'
import postgres from 'postgres'
import { allowed, ensure, type Command } from './input'
import { mailSettings, resendSender } from './signature-email'
import { startNotices } from './signature-notices'
import { displayRevision } from '../lib/revision'
import type { Site, Member, Doc, Account } from '../lib/types'

export type Session = { userId: string; account?: Account; siteId?: string; storage?: SupabaseClient }
export type Query = <T = never>(
  sql: string,
  params?: (string | number | boolean | Uint8Array | null)[],
) => Promise<T[]>
export type Scope = {
  q: Query
  account?: Account
  user: Member
  site: Site
  sites: Site[]
  members: Member[]
  storage?: SupabaseClient
}
export const demo = () => process.env.RDIF_MODE === 'demo'
export const accounts = () => process.env.RDIF_MODE === 'account'
export const examples = () => demo() && process.env.RDIF_TEST_FIXTURES === '1'
export const hash = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const roots = globalThis as typeof globalThis & {
  rdifLocal?: Promise<PGlite>
  rdifPool?: postgres.Sql
  rdifNotices?: ReturnType<typeof startNotices>
}
export const signatureMailer = () => roots.rdifNotices
export const sendsIssuedPdf = () => !!signatureMailer() && process.env.RDIF_ISSUE_EMAIL === '1'
export const localQuery =
  (tx: Transaction): Query =>
  async <T>(sql: string, params?: Parameters<Query>[1]) =>
    (await tx.query<T>(sql, params)).rows
export const cloudQuery =
  (tx: postgres.TransactionSql): Query =>
  async <T>(sql: string, params?: Parameters<Query>[1]) =>
    Array.from(await tx.unsafe(sql, params)) as T[]

async function initLocal() {
  ensure((demo() || accounts()) && process.env.RDIF_DATA_DIR, 'Datos locales sin configurar.', 503)
  const { PGlite } = await import('@electric-sql/pglite')
  const db = await PGlite.create(join(process.env.RDIF_DATA_DIR, 'pg'))
  try {
    const { rows } = await db.query<{ schema: string | null }>(`select to_regclass('rdif.sites') as schema`)
    if (!rows[0].schema) {
      const ddl = await readFile(join(process.cwd(), 'migrations', '001_core.sql'), 'utf8')
      await db.transaction(async (tx) => {
        await tx.exec(ddl)
        if (examples()) {
          const { seed } = await import('./seed')
          await seed(localQuery(tx))
        }
      })
    }
    if (accounts()) {
      await db.exec(await readFile(join(process.cwd(), 'migrations', '003_local_accounts.sql'), 'utf8'))
      await db.exec(await readFile(join(process.cwd(), 'migrations', '006_renewable_sessions.sql'), 'utf8'))
    }
    await db.exec(await readFile(join(process.cwd(), 'migrations', '004_templates.sql'), 'utf8'))
    await db.exec(await readFile(join(process.cwd(), 'migrations', '005_document_pages.sql'), 'utf8'))
    await db.exec(await readFile(join(process.cwd(), 'migrations', '007_local_document_index.sql'), 'utf8'))
    await db.exec(await readFile(join(process.cwd(), 'migrations', '009_local_closed_records.sql'), 'utf8'))
    if (accounts()) {
      await db.exec(await readFile(join(process.cwd(), 'migrations', '008_signature_notices.sql'), 'utf8'))
      await db.exec(await readFile(join(process.cwd(), 'migrations', '010_task_notices.sql'), 'utf8'))
      const mail = mailSettings()
      if (mail)
        roots.rdifNotices = startNotices(
          (fn) => db.transaction((tx) => fn(localQuery(tx))),
          resendSender(mail),
        )
    }
    return db
  } catch (e) {
    await db.close()
    throw e
  }
}
export async function closeLocal() {
  const instance = await roots.rdifLocal
  roots.rdifNotices?.stop()
  delete roots.rdifNotices
  if (instance) await instance.close()
  delete roots.rdifLocal
}
export async function localTransaction<T>(run: (q: Query) => Promise<T>): Promise<T> {
  allowed(demo() || accounts())
  const db = await (roots.rdifLocal ??= initLocal().catch((e) => {
    delete roots.rdifLocal
    throw e
  }))
  return db.transaction((tx) => run(localQuery(tx)))
}

const siteExists = async (q: Query) => (await q('select 1 from rdif.sites limit 1')).length > 0
export const hasLocalSite = () => localTransaction(siteExists)
const localNames = { field: 'Terreno', office: 'Oficina técnica', admin: 'Administración' }

export function createLocalSite({
  name,
  names,
}: Extract<Command, { action: 'createSite' }>): Promise<Session> {
  return localTransaction(async (q) => {
    // No hay ninguna fila de obra que bloquear durante la primera alta.
    await q('lock table rdif.sites in share row exclusive mode')
    ensure(!(await siteExists(q)), 'Ya existe una obra local. Actualiza la página para abrirla.')
    const siteId = crypto.randomUUID()
    await q('insert into rdif.sites(id,name) values ($1,$2)', [siteId, name])
    for (const role of ['field', 'office', 'admin'] as const) {
      await q('insert into rdif.members(site_id,id,name,role) values ($1,$2,$3,$2)', [
        siteId,
        role,
        names?.[role] || localNames[role],
      ])
    }
    return { userId: 'office', siteId }
  })
}

export async function transaction<T>(session: Session, run: (q: Query) => Promise<T>): Promise<T> {
  if (accounts()) allowed(session.account && session.userId === session.account.id)
  if (demo() || accounts()) return localTransaction(run)
  ensure(process.env.RDIF_MODE === 'supabase' && session.storage, 'Supabase sin configurar.', 503)
  return cloudTransaction('rdif.user_id', session.userId, run)
}

// Authentication may only access the row bound to this browser's random key.
// Site data still requires a Supabase-verified user in a separate transaction.
export function sessionTransaction<T>(digest: string, run: (q: Query) => Promise<T>) {
  return accounts() ? localTransaction(run) : cloudTransaction('rdif.session_digest', digest, run)
}

async function cloudTransaction<T>(
  setting: 'rdif.user_id' | 'rdif.session_digest',
  value: string,
  run: (q: Query) => Promise<T>,
) {
  ensure(process.env.RDIF_MODE === 'supabase' && process.env.DATABASE_URL, 'Supabase sin configurar.', 503)
  const sql = (roots.rdifPool ??= postgres(process.env.DATABASE_URL, {
    prepare: false,
    ssl: true,
    max: 5,
    connect_timeout: 10,
    idle_timeout: 30,
    onnotice: () => {},
  }))
  return (await sql.begin(async (tx) => {
    const q = cloudQuery(tx)
    const [identity] = await q<{ role: string }>(`select current_user as role, set_config($1,$2,true)`, [
      setting,
      value,
    ])
    ensure(identity.role === 'rdif_app', 'La conexión de la aplicación requiere el rol rdif_app.', 503)
    return run(q)
  })) as T
}

/** Una fila de obra serializa escrituras, revisiones y asignación de folios. */
export async function scoped<T>(session: Session, write: boolean, run: (scope: Scope) => Promise<T>) {
  return transaction(session, async (q) => {
    const sites = await q<Site>(
      `select s.id,s.name from rdif.sites s join rdif.members m on m.site_id=s.id
        where m.id=$1 and m.active order by s.id`,
      [session.userId],
    )
    const site = session.siteId ? sites.find((s) => s.id === session.siteId) : sites[0]
    allowed(site)
    await q('select id from rdif.sites where id=$1 ' + (write ? 'for update' : 'for share'), [site.id])
    const members = await q<Member>(
      accounts()
        ? 'select m.id,m.name,m.role,a.email,m.can_upload as "canUpload" from rdif.members m join rdif.accounts a on a.id=m.id where m.site_id=$1 and m.active order by m.role desc'
        : 'select id,name,role from rdif.members where site_id=$1 and active order by role desc',
      [site.id],
    )
    const user = members.find((m) => m.id === session.userId)
    allowed(user)
    return run({ q, user, site, sites, members, account: session.account, storage: session.storage })
  })
}

const bucket = 'rdif-private'
export async function storeFile(
  { q, site, storage }: Pick<Scope, 'q' | 'site' | 'storage'>,
  id: string,
  bytes: Uint8Array,
  folder: 'documents' | 'emissions',
) {
  const path = storage ? site.id + '/' + folder + '/' + crypto.randomUUID() + '.pdf' : null
  if (storage && path) {
    const { error } = await storage.storage
      .from(bucket)
      .upload(path, bytes, { contentType: 'application/pdf', upsert: false })
    ensure(!error, 'No se pudo guardar el PDF en el almacenamiento privado. Reintenta.', 503)
  }
  await q('insert into rdif.files(site_id,id,object_key,bytes,sha256) values ($1,$2,$3,$4,$5)', [
    site.id,
    id,
    path,
    storage ? null : bytes,
    hash(bytes),
  ])
}
export async function readFileBytes({ q, site, storage }: Pick<Scope, 'q' | 'site' | 'storage'>, id: string) {
  const [f] = await q<{ bytes: Uint8Array; object_key: string; sha256: string }>(
    'select object_key,bytes,sha256 from rdif.files where site_id=$1 and id=$2',
    [site.id, id],
  )
  ensure(f, 'Archivo no disponible para esta obra.', 404)
  let bytes = f.bytes
  if (storage) {
    ensure(f.object_key?.startsWith(site.id + '/'), 'La ruta del archivo no corresponde a la obra.', 403)
    const { data, error } = await storage.storage.from(bucket).download(f.object_key)
    ensure(!error && data, 'No se pudo recuperar el archivo privado. Reintenta.', 503)
    bytes = new Uint8Array(await data.arrayBuffer())
  }
  ensure(bytes && hash(bytes) === f.sha256, 'No se pudo comprobar la integridad del PDF. Reintenta.', 503)
  return new Uint8Array(bytes)
}

export async function addDocument(ctx: Pick<Scope, 'q' | 'site' | 'storage'>, doc: Doc, bytes: Uint8Array) {
  const { q, site } = ctx
  const { id, code, title, type, discipline, pages, current } = doc
  const rev = displayRevision(doc.rev)
  const prior = await q<{ rev: string }>('select rev from rdif.revisions where site_id=$1 and code=$2', [
    site.id,
    code,
  ])
  ensure(
    !prior.some((row) => displayRevision(row.rev) === rev),
    'Esta revisión ya está registrada. Usa una revisión nueva.',
  )
  await storeFile(ctx, id, bytes, 'documents')
  await q('insert into rdif.documents(site_id,code) values($1,$2) on conflict do nothing', [site.id, code])
  if (current)
    await q('update rdif.revisions set current=false where site_id=$1 and code=$2 and current', [
      site.id,
      code,
    ])
  await q(
    `insert into rdif.revisions(site_id,id,code,rev,title,type,discipline,pages,current)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [site.id, id, code, rev, title, type, discipline, pages, current],
  )
  if (type === 'Referencia')
    await q('insert into rdif.library(site_id,revision_id,scope) values ($1,$2,$3)', [
      site.id,
      id,
      'Referencia · ' + discipline,
    ])
}
