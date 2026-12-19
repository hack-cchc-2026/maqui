import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import type { NextRequest } from 'next/server'
import { allowed, ensure } from './input'
import { accounts, localTransaction } from './db'

const identities = new WeakMap<NextRequest, string>()
let keys: ReturnType<typeof createRemoteJWKSet> | undefined

export async function verifyIdentity(token: string, issuer: string, audience: string, key: JWTVerifyGetKey) {
  const { payload } = await jwtVerify(token, key, {
    issuer,
    audience,
    algorithms: ['RS256'],
    requiredClaims: ['exp', 'email', 'sub'],
  })
  allowed(typeof payload.email === 'string' && payload.email.length > 0)
  return payload.email.toLowerCase()
}

export async function authorizeEdge(req: NextRequest) {
  const host = req.headers.get('host')
  const { RDIF_ACCESS_HOST: domain, RDIF_ACCESS_TEAM: team, RDIF_ACCESS_AUD: aud } = process.env
  if (!accounts() || !domain || host !== domain) return false
  const jwt = req.headers.get('cf-access-jwt-assertion')
  allowed(jwt && team && /^[a-z0-9-]+$/.test(team) && aud && req.headers.get('x-forwarded-proto') === 'https')
  const issuer = 'https://' + team + '.cloudflareaccess.com'
  keys ??= createRemoteJWKSet(new URL(issuer + '/cdn-cgi/access/certs'), { timeoutDuration: 5000 })
  const email = await verifyIdentity(jwt, issuer, aud, keys).catch(() => undefined)
  allowed(email)
  identities.set(req, email)
  return true
}

export function remote(req: NextRequest) {
  return identities.has(req)
}

export function matchIdentity(req: NextRequest, email?: string) {
  if (remote(req))
    ensure(
      email?.toLowerCase() === identities.get(req),
      'Usa el mismo correo que verificaste en Cloudflare Access.',
      403,
    )
}

export async function checkMembership(req: NextRequest) {
  const email = identities.get(req)
  if (!email) return
  // La política perimetral puede conservar una sesión después de quitar un permiso.
  const valid = await localTransaction((q) =>
    q(
      `
    select 1 from rdif.accounts a
    where a.email=$1 and (exists(select 1 from rdif.members m where m.id=a.id and m.active)
      or exists(select 1 from rdif.installation i where i.owner_id=a.id))
    union all select 1 from rdif.pending_members where email=$1 limit 1`,
      [email],
    ),
  )
  allowed(valid.length > 0)
}
