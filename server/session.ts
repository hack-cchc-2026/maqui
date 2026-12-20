import { beginSession, credentials, endSession, lifetime } from './renewal'
import { AnalysisLimit } from './limits'
import { authorizeEdge, remote, matchIdentity, checkMembership, localInspector } from './access'
import { createHmac, randomBytes } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { identify, newSite, manage, selectSite } from './accounts'
import { accounts, createLocalSite, demo, examples, hasLocalSite, scoped, type Session } from './db'
import { command, Problem, allowed, ensure } from './input'
import { AnalysisError } from './analysis'
import { analysisSettings, workspace } from './repository'
import { execute } from './service'

const noStore = { 'Cache-Control': 'private, no-store' }
const localKey = globalThis as typeof globalThis & { rdifDemoKey?: Buffer }
const sign = (userId: string, site: string) =>
  createHmac('sha256', (localKey.rdifDemoKey ??= randomBytes(32)))
    .update(userId + '|' + site)
    .digest('hex')
const demoCookie = 'rdif-demo'
const sessionCookie = 'rdif-session'
const siteCookie = 'rdif-site'
const renewed = new WeakSet<NextRequest>()
function cookieSettings(req: NextRequest) {
  const secure =
    remote(req) ||
    req.nextUrl.protocol === 'https:' ||
    req.headers.get('x-forwarded-proto') === 'https' ||
    !!process.env.RAILWAY_ENVIRONMENT
  return { httpOnly: true, path: '/api', sameSite: 'strict' as const, secure }
}
async function validateRequest(req: NextRequest) {
  const edge = await authorizeEdge(req)
  const host = req.headers.get('host')
  if (!edge && (demo() || accounts()))
    allowed(
      !!host && /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host) && !process.env.RAILWAY_ENVIRONMENT,
    )
  const origin = req.headers.get('origin')
  if (origin)
    allowed(edge ? origin === 'https://' + host : URL.canParse(origin) && new URL(origin).host === host)
  const source = req.headers.get('sec-fetch-site')
  allowed(!source || source === 'same-origin' || source === 'none')
}
function client(token?: string) {
  const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key } = process.env
  ensure(!demo() && url && key, 'Supabase sin configurar.', 503)
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    ...(token ? { accessToken: async () => token } : {}),
    global: {
      fetch: (input, init) =>
        fetch(input, { ...init, cache: 'no-store', signal: AbortSignal.timeout(20000) }),
    },
  })
}
export async function session(req: NextRequest, initial = false): Promise<Session> {
  if (demo()) {
    const [id, siteId, signature] = req.cookies.get(demoCookie)?.value.split('.') ?? []
    if (id && siteId && signature === sign(id, siteId)) return { userId: id, siteId }
    ensure(initial, 'Abre la obra para iniciar la sesión local.', 401)
    return { userId: examples() ? 'field' : 'office' }
  }
  const handle = req.cookies.get(sessionCookie)?.value
  ensure(handle, 'Ingresa con tu cuenta de obra.', 401)
  const token = await credentials(handle, client)
  const { data, error } = await client().auth.getUser(token.access)
  if (error && (!error.status || error.status >= 500 || error.status === 429))
    throw new Problem('No se pudo verificar la sesión con Supabase. Reintenta.', 503)
  ensure(
    data.user && !error && (!token.id || data.user.id === token.id),
    'Tu sesión venció. Vuelve a ingresar.',
    401,
  )
  matchIdentity(req, data.user.email)
  const actor: Session = accounts()
    ? await identify(data.user, handle)
    : { userId: data.user.id, storage: client(token.access) }
  if (actor.account?.canCreate && localInspector(req)) actor.account.canInspect = true
  if (token.renewed) renewed.add(req)
  return { ...actor, siteId: req.cookies.get(siteCookie)?.value }
}

export async function withErrors(req: NextRequest, run: () => Promise<Response>) {
  try {
    await validateRequest(req)
    await checkMembership(req)
    const response = await run()
    // Both JSON/NDJSON and direct PDF responses can be the first request after idle time.
    if (renewed.has(req)) {
      const cookie = new NextResponse(null)
      cookie.cookies.set(sessionCookie, req.cookies.get(sessionCookie)!.value, {
        ...cookieSettings(req),
        maxAge: lifetime,
      })
      response.headers.append('Set-Cookie', cookie.headers.get('Set-Cookie')!)
    }
    return response
  } catch (e) {
    let status = 503,
      message = demo()
        ? 'No se pudo completar la operación local. Vuelve a intentarlo.'
        : 'No se pudo completar la operación en Supabase. Revisa la conexión y reintenta.'
    if (e instanceof Problem) {
      status = e.status
      message = e.message
    } else if (e instanceof AnalysisError) {
      status = 502
      message = e.message
    } else if (e instanceof z.ZodError) {
      status = 422
      if (e.issues.some((i) => i.path[0] === 'boxes'))
        message = 'Marca al menos Asunto y Consulta formal, sin superponer ni repetir campos.'
      else if (e.issues.some((issue) => issue.path[0] === 'name' || issue.path[0] === 'names'))
        message =
          'Escribe el nombre de la obra (hasta 120 caracteres) y revisa los perfiles (hasta 80 cada uno).'
      else if (e.issues.some((issue) => issue.path[0] === 'file'))
        message = 'Adjunta un archivo PDF de hasta 16 MiB.'
      else
        message =
          'Revisa los datos enviados. Una RDI admite una sola problemática y hasta 5.000 caracteres por campo.'
    } else if (e instanceof SyntaxError) {
      status = 400
      message = 'La solicitud no es válida.'
    } else if (process.env.NODE_ENV === 'development')
      console.error('Error interno RDIF', e instanceof Error ? e.name : 'desconocido')
    return NextResponse.json(
      { error: message, ...(e instanceof AnalysisLimit ? { limit: e.limit } : {}) },
      { status, headers: noStore },
    )
  }
}

async function readCommand(req: NextRequest) {
  const type = req.headers.get('content-type') ?? ''
  const isUpload = type.startsWith('multipart/form-data')
  ensure(isUpload || type.startsWith('application/json'), 'Tipo de solicitud no admitido.', 415)
  const maxBytes = isUpload ? 17 * 1024 * 1024 : 512 * 1024
  ensure(Number(req.headers.get('content-length')) <= maxBytes, 'Solicitud demasiado grande.', 413)
  const reader = req.body?.getReader()
  ensure(reader, 'La solicitud está vacía.', 400)
  const chunks: Uint8Array[] = []
  let length = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > maxBytes) {
      await reader.cancel().catch(() => undefined)
      throw new Problem('Solicitud demasiado grande.', 413)
    }
    chunks.push(value)
  }
  const data = Buffer.concat(chunks, length)
  if (!isUpload) return command.parse(JSON.parse(new TextDecoder().decode(data)))
  const form = await new Response(data, { headers: { 'Content-Type': type } }).formData()
  ensure(
    (form.get('action') === 'upload' ||
      form.get('action') === 'editDocument' ||
      form.get('action') === 'template') &&
      form.getAll('file').length === 1,
    'Adjunta un solo archivo PDF.',
    422,
  )
  return command.parse(Object.fromEntries(form))
}

export async function work(req: NextRequest) {
  const action = req.method === 'POST' ? await readCommand(req) : undefined
  const settings = cookieSettings(req)
  if (action && accounts())
    allowed(
      req.headers.get('origin') ===
        (remote(req) ? 'https:' : req.nextUrl.protocol) + '//' + req.headers.get('host'),
    )
  if (action?.action === 'logout') {
    const handle = req.cookies.get(sessionCookie)?.value
    const token = !demo() && handle ? await endSession(handle) : undefined
    if (token) {
      const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = process.env
      await fetch(SUPABASE_URL + '/auth/v1/logout?scope=local', {
        method: 'POST',
        headers: { apikey: SUPABASE_PUBLISHABLE_KEY!, Authorization: 'Bearer ' + token },
        signal: AbortSignal.timeout(5000),
      }).catch(() => undefined)
    }
    const response = NextResponse.json({}, { headers: noStore })
    for (const name of [sessionCookie, siteCookie, demoCookie])
      response.cookies.set(name, '', { ...settings, maxAge: 0 })
    return response
  }

  if (action?.action === 'signup' || action?.action === 'login') matchIdentity(req, action.email)
  if (action?.action === 'signup') {
    allowed(accounts())
    const { error } = await client().auth.signUp({
      email: action.email,
      password: action.password,
      options: { data: { full_name: action.name } },
    })
    if (error && error.code !== 'user_already_exists') {
      if (error.status === 429)
        throw new Problem('Demasiados intentos. Espera unos minutos antes de solicitar otro correo.', 429)
      throw new Problem(
        'No se pudo registrar la cuenta. Comprueba el correo y usa una contraseña segura de al menos 10 caracteres.',
        422,
      )
    }
    return NextResponse.json({ checkEmail: true }, { headers: noStore })
  }
  if (action?.action === 'login') {
    allowed(!demo())
    const { data, error } = await client().auth.signInWithPassword({
      email: action.email,
      password: action.password,
    })
    if (error && (!error.status || error.status >= 500))
      throw new Problem('Supabase no está disponible. Vuelve a intentarlo.', 503)
    ensure(
      data.user && data.session && !error,
      'No se pudo iniciar sesión. Revisa tu correo y contraseña.',
      401,
    )
    matchIdentity(req, data.user.email)
    const login = await beginSession(data.session)
    const actor = accounts()
      ? await identify(data.user, login.handle, login)
      : { userId: data.user.id, storage: client(data.session.access_token) }
    const response = await openWorkspace(actor, true).catch(async (error) => {
      await endSession(login.handle)
      throw error
    })
    response.cookies.set(sessionCookie, login.handle, { ...settings, maxAge: lifetime })
    return response
  }

  async function openWorkspace(actor: Session, initial = false) {
    if (actor.account?.canCreate && localInspector(req)) actor.account.canInspect = true
    if (accounts() && initial) {
      actor.siteId = await selectSite(actor)
      if (!actor.siteId) {
        const response = NextResponse.json(
          { needsSite: true, mode: 'account', account: actor.account, ...analysisSettings() },
          { headers: noStore },
        )
        response.cookies.set(siteCookie, '', { ...settings, maxAge: 0 })
        return response
      }
    }
    const w = await scoped(actor, false, workspace)
    const response = NextResponse.json(w, { headers: noStore })
    if (demo())
      response.cookies.set(demoCookie, [w.user.id, w.site.id, sign(w.user.id, w.site.id)].join('.'), settings)
    else response.cookies.set(siteCookie, w.site.id, settings)
    return response
  }

  if (action?.action === 'createSite') {
    allowed(demo() && req.headers.get('origin') === req.nextUrl.protocol + '//' + req.headers.get('host'))
    return openWorkspace(await createLocalSite(action))
  }
  if (!action && demo() && !(await hasLocalSite())) {
    return NextResponse.json({ needsSite: true, mode: 'demo', ...analysisSettings() }, { headers: noStore })
  }

  let actor = await session(req, !action)
  if (action?.action === 'newSite') {
    await newSite(actor, action.name)
    return openWorkspace(actor)
  }
  if (
    action?.action === 'assignMember' ||
    action?.action === 'changeMember' ||
    action?.action === 'cancelMember'
  ) {
    await manage(actor, action)
    return openWorkspace(actor)
  }
  if (action?.action === 'profile' || action?.action === 'site') {
    ensure(
      action.userId === actor.userId && action.siteId === actor.siteId,
      'Cambió la sesión. Actualiza la página.',
    )
    if (action.action === 'profile') {
      allowed(demo() && ['field', 'office', 'admin'].includes(action.id))
      actor = { userId: action.id, siteId: actor.siteId }
    } else actor.siteId = action.id
  } else if (action?.action === 'analyze' && req.headers.get('accept') === 'application/x-ndjson') {
    const encoder = new TextEncoder()
    let active = true
    const stream = new ReadableStream({
      async start(controller) {
        function send(record: unknown) {
          if (!active) return
          try {
            controller.enqueue(encoder.encode(JSON.stringify(record) + '\n'))
          } catch {
            active = false
          }
        }
        const pulse = setInterval(() => send({ heartbeat: true }), 10000)
        try {
          const result = await withErrors(req, async () =>
            NextResponse.json(await execute(actor, action, (activity) => send({ activity }))),
          )
          send(await result.json())
        } finally {
          clearInterval(pulse)
          if (active) controller.close()
        }
      },
      cancel() {
        active = false
      },
    })
    return new Response(stream, {
      headers: { ...noStore, 'Content-Type': 'application/x-ndjson', 'X-Accel-Buffering': 'no' },
    })
  } else if (action) return NextResponse.json(await execute(actor, action), { headers: noStore })

  return openWorkspace(actor, !action)
}
