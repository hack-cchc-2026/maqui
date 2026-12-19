import type { NextRequest } from 'next/server'
import { withErrors, work } from '../../../server/session'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const GET = (request: NextRequest) => withErrors(request, () => work(request))
export const POST = GET
