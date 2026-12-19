import { randomBytes } from 'node:crypto'
import { CompactEncrypt, compactDecrypt } from 'jose'
import type { Session as AuthSession, SupabaseClient } from '@supabase/supabase-js'
import { accounts, hash, sessionTransaction, type Query } from './db'
import { ensure, Problem } from './input'

export const lifetime = 30 * 24 * 60 * 60
const now = () => Math.floor(Date.now() / 1000)
const expired = 'Tu sesión venció. Vuelve a ingresar.'
const unavailable = 'No se pudo renovar la sesión con Supabase. Reintenta.'
const prefix = 'v1_'
export const renewable = (handle: string) => handle.startsWith(prefix)
const key = (handle: string) => Buffer.from(handle.slice(prefix.length), 'base64url')
type Credentials = { id: string; access: string; refresh: string; renewAt: number }
type Stored = { account_id: string; sealed: string }

// The browser holds a random, HttpOnly capability. Neither the server-side
// digest nor the encrypted database row alone can recover Supabase tokens.
async function seal(handle: string, session: AuthSession) {
  const { user, access_token, refresh_token, expires_in, expires_at } = session
  ensure(user?.id && access_token && refresh_token && expires_in > 0, unavailable, 503)
  const expiry = expires_at ?? now() + expires_in
  const credentials: Credentials = {
    id: user.id,
    access: access_token,
    refresh: refresh_token,
    renewAt: expiry - Math.min(60, Math.floor(expires_in / 4)),
  }
  return new CompactEncrypt(Buffer.from(JSON.stringify(credentials)))
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .encrypt(key(handle))
}

async function unseal(handle: string, row: Stored): Promise<Credentials> {
  try {
    const { plaintext } = await compactDecrypt(row.sealed, key(handle), {
      keyManagementAlgorithms: ['dir'],
      contentEncryptionAlgorithms: ['A256GCM'],
    })
    const data: Credentials = JSON.parse(Buffer.from(plaintext).toString())
    ensure(data.id === row.account_id, expired, 401)
    return data
  } catch {
    throw new Problem(expired, 401)
  }
}

export async function beginSession(session: AuthSession) {
  const handle = prefix + randomBytes(32).toString('base64url')
  const sealed = await seal(handle, session)
  const expires = now() + lifetime
  // The local registration transaction also creates the account and consumes invitations.
  if (!accounts()) {
    const digest = hash(handle)
    await sessionTransaction(digest, (q) =>
      q('insert into rdif.sessions(digest,account_id,expires_at,sealed) values($1,$2,to_timestamp($3),$4)', [
        digest,
        session.user.id,
        expires,
        sealed,
      ]),
    )
  }
  return { handle, sealed, expires }
}

async function read(q: Query, digest: string, lock = false) {
  const [row] = await q<Stored>(
    'select account_id,sealed from rdif.sessions where digest=$1 and expires_at>now()' +
      (lock ? ' for update' : ''),
    [digest],
  )
  ensure(row?.sealed, expired, 401)
  return row
}

type Refresh = () => SupabaseClient
const shared = globalThis as typeof globalThis & { rdifRotations?: Map<string, Promise<Credentials>> }
const rotating = (shared.rdifRotations ??= new Map())

async function rotate(handle: string, previous: Stored, auth: Refresh) {
  const digest = hash(handle)
  const exchange = async (row: Stored, save: (sealed: string | null) => Promise<void>) => {
    const old = await unseal(handle, row)
    if (row.sealed !== previous.sealed) return old
    const { data, error } = await auth().auth.refreshSession({ refresh_token: old.refresh })
    if (error && ![400, 401, 403].includes(error.status ?? 0)) throw new Problem(unavailable, 503)
    if (error || !data.session || data.user?.id !== old.id || data.session.user.id !== old.id) {
      await save(null)
      return
    }
    const sealed = await seal(handle, data.session)
    await save(sealed)
    return unseal(handle, { ...row, sealed })
  }
  async function store(q: Query, sealed: string | null) {
    if (!sealed) {
      await q('delete from rdif.sessions where digest=$1 and sealed=$2', [digest, previous.sealed])
      return
    }
    // A concurrent logout must win. Refresh never inserts or reactivates a session.
    const rows = await q(
      'update rdif.sessions set sealed=$3,expires_at=to_timestamp($4) where digest=$1 and sealed=$2 and expires_at>now() returning digest',
      [digest, previous.sealed, sealed, now() + lifetime],
    )
    ensure(rows.length, expired, 401)
  }
  // PGlite has a single owner. Do not stall other users' queries during a network call.
  // On shared PostgreSQL, serialize token rotation across workers with a per-session lock.
  const result = accounts()
    ? await exchange(await sessionTransaction(digest, (q) => read(q, digest)), (sealed) =>
        sessionTransaction(digest, (q) => store(q, sealed)),
      )
    : await sessionTransaction(digest, async (q) =>
        exchange(await read(q, digest, true), (sealed) => store(q, sealed)),
      )
  ensure(result, expired, 401)
  return result
}

export async function credentials(handle: string, auth: Refresh) {
  // A previous build stored only a short-lived access token. Keep it usable until expiry.
  if (!renewable(handle)) return { access: handle, renewed: false, id: undefined }
  const digest = hash(handle)
  const row = await sessionTransaction(digest, (q) => read(q, digest))
  const current = await unseal(handle, row)
  if (current.renewAt > now()) return { access: current.access, id: current.id, renewed: false }
  let pending = rotating.get(digest)
  if (!pending) {
    pending = rotate(handle, row, auth).finally(() => rotating.delete(digest))
    rotating.set(digest, pending)
  }
  const next = await pending
  return { access: next.access, id: next.id, renewed: true }
}

export async function endSession(handle: string) {
  if (!renewable(handle) && !accounts()) return handle
  const digest = hash(handle)
  const [row] = await sessionTransaction(digest, (q) =>
    q<Stored>('delete from rdif.sessions where digest=$1 returning account_id,sealed', [digest]),
  )
  if (!renewable(handle)) return handle
  if (row?.sealed) return (await unseal(handle, row).catch(() => undefined))?.access
}
