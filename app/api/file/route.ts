import type { NextRequest } from 'next/server'
import { withErrors, session } from '../../../server/session'
import { download } from '../../../server/service'
import { ensure } from '../../../server/input'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const GET = (request: NextRequest) =>
  withErrors(request, async () => {
    const params = request.nextUrl.searchParams
    const kinds = (['doc', 'rdi', 'preview'] as const).filter((k) => params.has(k))
    ensure(kinds.length === 1, 'Selecciona un solo documento.', 400)
    const { bytes, name } = await download(await session(request), kinds[0], params.get(kinds[0])!)
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Cache-Control': 'private, no-store',
        'Content-Disposition': 'inline; filename="' + name.replace(/[^a-z0-9-]/gi, '_') + '.pdf"',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  })
