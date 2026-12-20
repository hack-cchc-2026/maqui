import type { NextRequest } from 'next/server'
import { localInspector } from '../../../server/access'
import { inspection, inspectData } from '../../../server/inspector'
import { allowed, ensure } from '../../../server/input'
import { session, withErrors } from '../../../server/session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store' }

export function POST(req: NextRequest) {
  // Refuse tunnel traffic before attempting even a Cloudflare or Supabase lookup.
  if (!localInspector(req))
    return Response.json({ error: 'Acceso local requerido.' }, { status: 403, headers })
  return withErrors(req, async () => {
    allowed(req.headers.has('origin') && req.headers.get('sec-fetch-site') === 'same-origin')
    const actor = await session(req)
    allowed(actor.account?.canCreate)
    const length = Number(req.headers.get('content-length'))
    ensure(
      length > 0 && length <= 4096 && req.headers.get('content-type') === 'application/json',
      'Consulta no válida.',
      400,
    )
    const parsed = inspection.safeParse(await req.json())
    ensure(parsed.success, 'Consulta no válida.', 422)
    return Response.json(await inspectData(actor, parsed.data), { headers })
  })
}
