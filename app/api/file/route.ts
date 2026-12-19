import { viewHeader } from '../../../lib/raster'
import { cachedRaster } from '../../../server/pdf'
import type { NextRequest } from 'next/server'
import { withErrors, session } from '../../../server/session'
import { download } from '../../../server/service'
import { ensure } from '../../../server/input'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const GET = (request: NextRequest) =>
  withErrors(request, async () => {
    const params = request.nextUrl.searchParams
    const kinds = (['doc', 'rdi', 'preview', 'follow'] as const).filter((k) => params.has(k))
    ensure(kinds.length === 1, 'Selecciona un solo documento.', 400)
    const { bytes, name } = await download(await session(request), kinds[0], params.get(kinds[0])!)
    const preferred = request.headers.get(viewHeader)
    const common = {
      'Cache-Control': 'private, no-store',
      Vary: viewHeader,
      'X-Content-Type-Options': 'nosniff',
    }
    if (kinds[0] === 'doc' && preferred) {
      const raster = cachedRaster(bytes, preferred)
      if (raster) return Response.json(raster, { headers: common })
    }
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': 'application/pdf',
        ...common,
        'Content-Disposition': 'inline; filename="' + name.replace(/[^a-z0-9-]/gi, '_') + '.pdf"',
      },
    })
  })
