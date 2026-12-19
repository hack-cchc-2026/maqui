'use client'

import { useState, useRef, useEffect } from 'react'
import dynamic from 'next/dynamic'
import {
  ArrowLeft,
  ChevronDown,
  Check,
  FilePlus2,
  FileText,
  FolderOpen,
  Building2,
  CircleHelp,
  ListChecks,
  PanelRightOpen,
  LoaderCircle,
  PencilLine,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  X,
  MapPin,
  TriangleAlert,
  ChevronRight,
  LogOut,
  WifiOff,
  UsersRound,
} from 'lucide-react'
import { roles, type Doc, type Rdi, type Workspace, type Issue, type Content, type Crop } from '@/lib/types'
import { type Item, Modal, Avatar, task, docItem, fileUrl, Library, when, nextRole } from './common'
import { Interview, Findings, Versions, Diff, Editor, List, proposal } from './cases'
import Building from './Building'
import { Docs } from './Documents'
import { styles as writingStyles } from '@/lib/template'
import { Access, SiteName, Team } from './Account'
import styles from './SiteSetup.module.css'
import { SiteSetup, type Setup } from './SiteSetup'

const TemplateEditor = dynamic(() => import('./TemplateEditor').then((m) => m.TemplateEditor), {
  ssr: false,
  loading: () => <p>Preparando editor…</p>,
})
const BulkUpload = dynamic(() => import('./BulkUpload').then((m) => m.BulkUpload), {
  ssr: false,
  loading: () => <p>Preparando la carga…</p>,
})
const Viewer = dynamic(() => import('./Viewer'), {
  ssr: false,
  loading: () => <p className="empty">Abriendo visor…</p>,
})
type Result = Workspace & { ids?: string[]; focus?: string }
type View = 'new' | 'research' | 'editor' | 'tasks' | 'list' | 'docs'
const nav = [
  ['new', 'Nueva investigación', Plus],
  ['tasks', 'Mis tareas', ListChecks],
  ['list', 'RDI', FileText],
  ['docs', 'Documentación', FolderOpen],
] as const
const labels = {
  sign: 'Confirmar firma',
  issue: 'Confirmar emisión',
  return: 'Devolver al autor',
  close: 'Cerrar sin emitir',
  justify: 'Justificar revisión anterior',
}
type Approval = keyof typeof labels
type Dialog =
  | Approval
  | 'help'
  | 'format'
  | 'template'
  | 'upload'
  | 'profile'
  | 'site'
  | 'changes'
  | 'history'
  | 'context'
  | 'viewer'
  | 'place'
  | 'dismiss'
  | 'conflict'
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
function Logo() {
  return (
    <div className="logo">
      <svg viewBox="0 0 40 40" fill="currentColor" aria-hidden>
        <path d="m4 11 16-8 16 8-6 3-10-5-10 5v18l-6-3zM14 17l6-3v23l-6-3zM24 19l6-3v15l-6 3z" />
      </svg>
      <span>
        RDI <em>Facil</em>
      </span>
    </div>
  )
}
type AccountSetup = { needsSite: true; mode: 'account'; account: NonNullable<Workspace['account']> }
type Initial = Result | Setup | AccountSetup
async function api(): Promise<Initial>
async function api(action: 'login', payload: Record<string, unknown>): Promise<Result | AccountSetup>
async function api(action: 'signup', payload: Record<string, unknown>): Promise<{ checkEmail: true }>
async function api(
  action: string | undefined,
  payload: Record<string, unknown> | FormData,
  w?: Workspace,
  onProgress?: (line: string) => void,
): Promise<Result>
async function api(
  action?: string,
  payload: Record<string, unknown> | FormData = {},
  w?: Workspace,
  onProgress?: (line: string) => void,
): Promise<Initial | { checkEmail: true }> {
  const auth = w ? { userId: w.user.id, siteId: w.site.id } : {}
  const upload = payload instanceof FormData
  if (upload) for (const [key, value] of Object.entries({ ...auth, action })) payload.set(key, String(value))
  let response
  try {
    response = await fetch(
      '/api/work',
      action
        ? {
            method: 'POST',
            body: upload ? payload : JSON.stringify({ ...auth, action, ...payload }),
            headers: upload
              ? {}
              : {
                  'Content-Type': 'application/json',
                  Accept: onProgress ? 'application/x-ndjson' : 'application/json',
                },
            signal: AbortSignal.timeout(140000),
          }
        : { cache: 'no-store' },
    )
  } catch {
    throw Error('Se perdió la conexión. Conservamos el texto de esta pantalla. Vuelve a intentarlo.')
  }
  if (onProgress && response.body && response.headers.get('content-type')?.includes('x-ndjson')) {
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    let rest = ''
    for (;;) {
      const { done, value } = await reader.read().catch(() => ({ done: true, value: '' }))
      if (done) {
        if (!upload && payload.attemptId && w) {
          onProgress('Conexión interrumpida · comprobando el resultado guardado')
          for (const delay of [0, 2000, 4000, 8000, 12000]) {
            if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
            const latest = await api().catch(() => null)
            if (!latest) continue
            if ('needsSite' in latest || latest.site.id !== w.site.id || latest.user.id !== w.user.id) break
            const current = latest.issues.find((i) => i.id === payload.id)
            if (!current || current.closed) break
            if (current.finding?.attemptId === payload.attemptId) return latest
          }
        }
        throw Error(
          'Se interrumpió la conexión antes de confirmar el resultado. Actualiza la ficha antes de reintentar.',
        )
      }
      const lines = (rest + value).split('\n')
      rest = lines.pop() || ''
      for (const line of lines) {
        const event = JSON.parse(line)
        if (event.heartbeat) continue
        if (event.error) throw Object.assign(Error(event.error), { limit: event.limit })
        if (event.activity) onProgress(event.activity)
        else return event
      }
    }
  }
  const result = await response.json().catch(() => null)
  if (!response.ok || !result)
    throw Object.assign(new Error(result?.error || 'El servidor no respondió. Vuelve a intentarlo.'), {
      status: response.status,
      limit: result?.limit,
    })
  if (result.needsSite && action !== 'login' && (action || w))
    throw Error('La obra cambió. Recarga la página para continuar.')
  return result
}

export default function Page() {
  const [w, setW] = useState<Initial>()
  const [error, setError] = useState('')
  const [login, setLogin] = useState(false)
  useEffect(() => {
    let live = true
    api()
      .then((data) => {
        if (live) setW(data)
      })
      .catch((e) => {
        if (live) {
          if (e.status === 401) setLogin(true)
          else setError(e.message)
        }
      })
    return () => {
      live = false
    }
  }, [])
  if ((!w && login) || (w && 'needsSite' in w && w.mode === 'account'))
    return (
      <AccountAccess
        canCreate={w?.account.canCreate}
        email={w?.account.email}
        accept={setW}
        reset={() => {
          setW(undefined)
          setLogin(true)
        }}
      />
    )
  if (!w)
    return (
      <main className="splash">
        <Logo />
        {error ? (
          <p role="alert">
            {error} <button onClick={() => location.reload()}>Reintentar</button>
          </p>
        ) : (
          <p>
            <LoaderCircle className="spin" /> Abriendo la obra…
          </p>
        )}
      </main>
    )
  if ('needsSite' in w)
    return (
      <SiteSetup setup={w} create={async (data) => setW(await api('createSite', data))}>
        <Logo />
      </SiteSetup>
    )
  return <Desk initial={w} />
}
function AccountAccess({
  accept,
  reset,
  email,
  canCreate,
  resume,
}: {
  accept: (result: Initial) => void
  reset?: () => void
  email?: string
  canCreate?: boolean
  resume?: Workspace
}) {
  async function authenticated<T>(request: Promise<T>) {
    try {
      return await request
    } catch (e) {
      if ((e as { status?: number }).status === 401) reset?.()
      throw e
    }
  }
  return (
    <Access
      email={email}
      canCreate={canCreate}
      resume={resume && (resume.account?.email || '')}
      enter={async (data) => {
        let result = await api('login', data)
        if (resume) {
          if ('needsSite' in result || result.user.id !== resume.user.id)
            throw Error('Inicia sesión con la cuenta anterior para continuar.')
          if (result.site.id !== resume.site.id) result = await api('site', { id: resume.site.id }, result)
        }
        accept(result)
      }}
      register={async (data) => {
        await api('signup', data)
      }}
      create={async (data) => accept(await authenticated(api('newSite', data)))}
      refresh={async () => {
        const result = await authenticated(api())
        accept(result)
        return 'site' in result
      }}
      logout={async () => {
        await authenticated(api('logout', {}))
        reset?.()
      }}
    >
      <Logo />
    </Access>
  )
}

function Desk({ initial }: { initial: Workspace }) {
  const [w, set] = useState(initial)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [expired, setExpired] = useState(false)
  const canManage = w.mode === 'account' && w.user.role === 'admin'
  const [view, setView] = useState<View>(
    w.mode !== 'supabase' && w.user.role !== 'field' && !w.docs.length && !w.issues.length
      ? 'docs'
      : w.user.role === 'admin'
        ? 'tasks'
        : 'new',
  )
  const [error, setError] = useState('')
  const [notice, notify] = useState('')
  const [busy, setBusy] = useState(false)
  const [dialog, modal] = useState<Dialog>()
  const [visible, library] = useState(true)
  const [text, write] = useState('')
  const [place, locationText] = useState('')
  const [requestId, request] = useState('')
  const [group, groupIds] = useState<string[]>([])
  const [current, select] = useState('')
  const [edit, editing] = useState(false)
  const [draft, update] = useState<{ id: string; version: number; content: Content }>()
  const [proposed, propose] = useState<Content>()
  const [doc, documentToUpload] = useState<Doc>()
  const [items, files] = useState<Item[]>([])
  const [target, choose] = useState<Issue>()
  const [reason, explain] = useState('')
  const [limits, setLimits] = useState<Record<string, string | undefined>>({})
  const [progress, run] = useState<Record<string, string>>({})
  const [activity, report] = useState<Record<string, string[]>>({})
  const [crop, setCrop] = useState<Crop>()
  const requestLock = useRef(false)
  const unsent = useRef(new Map<string, { text: string; place: string; requestId: string }>())
  const role = w.user.role
  const r = w.rdis.find((d) => d.id === current)
  const issue = w.issues.find((i) => i.id === (r?.issueId || current))
  const issues = group.map((id) => w.issues.find((i) => i.id === id)).filter((i): i is Issue => !!i)
  const data = draft && draft.id === r?.id ? draft.content : r?.content
  const dirty = !!r && !!draft && draft.id === r.id && !same(r.content, draft.content)
  const authorMode =
    !!r && task(r, w.user) && (r.state === 'draft' || r.state === 'returned' || role === 'admin')
  const updating = issue && progress[issue.id] === 'busy'
  const todo = w.rdis.filter((x) => task(x, w.user)).length
  const credentials = w.mode === 'demo'
  const local = w.ai === 'demo'
  const manual = local && !w.examples
  const title =
    view === 'new'
      ? 'Nueva investigación'
      : view === 'research'
        ? 'Investigación'
        : view === 'editor'
          ? r?.folio || 'Ficha de RDI'
          : view === 'tasks'
            ? 'Mis tareas'
            : view === 'docs'
              ? 'Documentación'
              : 'Registro de RDI'

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => notify(''), 4400)
    return () => clearTimeout(t)
  }, [notice])
  useEffect(() => {
    if (!dirty && !text) return
    const stop = (e: BeforeUnloadEvent) => {
      e.preventDefault()
    }
    window.addEventListener('beforeunload', stop)
    return () => window.removeEventListener('beforeunload', stop)
  }, [dirty, text])

  function popup(d?: Dialog) {
    setError('')
    modal(d)
    explain('')
  }
  function show(list: Item[]) {
    files(list)
    popup('viewer')
  }
  function change(c: Content) {
    if (r) update({ id: r.id, content: c, version: draft?.id === r.id ? draft.version : r.version })
  }
  async function call(action?: string, body: Record<string, unknown> | FormData = {}, from = w) {
    const result = await api(action, body, from)
    if (action === 'logout') {
      location.reload()
      return result
    }
    set(result)
    return result
  }
  function perform(f: () => Promise<unknown>) {
    if (requestLock.current) return
    requestLock.current = true
    setBusy(true)
    setError('')
    void f()
      .catch(async (e) => {
        if (e.status === 401) setExpired(true)
        if (e.status === 409 || e.status === 403) {
          const fresh = await api().catch(() => null)
          if (fresh && 'site' in fresh && fresh.site.id === w.site.id && fresh.user.id === w.user.id) {
            set(fresh)
            if (dirty && fresh.rdis.find((x) => x.id === r?.id)?.version !== draft?.version) modal('conflict')
          }
        }
        setError(e.message)
        if (!dialog) window.scrollTo(0, 0)
      })
      .finally(() => {
        requestLock.current = false
        setBusy(false)
      })
  }
  async function save() {
    if (!r || !data || !dirty) return w
    if (r.version !== draft?.version) {
      popup('conflict')
      throw Error('Hay una versión más reciente. Compara los cambios antes de seguir.')
    }
    const next = await call('save', { ...expected(r), content: data })
    update(undefined)
    return next
  }
  function expected(record: Rdi) {
    return { id: record.id, version: record.version, state: record.state }
  }
  async function investigate(id: string, from = w, selection?: Crop) {
    setLimits((prev) => ({ ...prev, [id]: undefined }))
    report((p) => ({ ...p, [id]: [] }))
    run((p) => ({ ...p, [id]: 'busy' }))
    try {
      const fresh = await api(
        'analyze',
        { id, crop: selection, attemptId: crypto.randomUUID() },
        from,
        (line) => report((p) => ({ ...p, [id]: [...(p[id] || []), line] })),
      )
      set((prev) =>
        prev.site.id !== from.site.id || prev.user.id !== from.user.id
          ? prev
          : {
              ...prev,
              issues: prev.issues.map((i) =>
                i.id === id && !i.closed ? fresh.issues.find((n) => n.id === id) || i : i,
              ),
            },
      )
      run((p) => ({ ...p, [id]: '' }))
    } catch (e) {
      if ((e as { status?: number }).status === 401) setExpired(true)
      setLimits((prev) => ({ ...prev, [id]: (e as { limit?: string }).limit }))
      run((p) => ({ ...p, [id]: (e as Error).message }))
    }
  }
  function go(next: View, id = '') {
    setView(next)
    select(id)
    popup()
    editing(false)
    update(undefined)
    setCrop(undefined)
    window.scrollTo(0, 0)
  }
  function navTo(next: View, id = '') {
    perform(async () => {
      await save()
      if (['tasks', 'docs', 'list'].includes(next)) await call()
      go(next, id)
    })
  }
  function open(record: Rdi) {
    navTo('editor', record.id)
  }
  async function create(id: string, from = w) {
    const result = await call('create', { id }, from)
    go('editor', result.focus)
    if (!result.issues.find((i) => i.id === id)?.finding && progress[id] !== 'busy')
      void investigate(id, result)
  }
  function start(quick: boolean) {
    perform(async () => {
      const rid = requestId || crypto.randomUUID()
      request(rid)
      const fresh = await call('split', { text: [place, text].filter(Boolean).join('. '), requestId: rid })
      const ids = fresh.ids!
      groupIds(ids)
      if (quick && ids.length === 1) await create(ids[0], fresh)
      else {
        go('research', ids[0])
        if (!quick) {
          // Como máximo dos investigaciones en curso por envío.
          const queue = [...ids]
          const next = async () => {
            while (queue.length) {
              const id = queue.shift()
              if (id) await investigate(id, fresh)
            }
          }
          void next()
          void next()
        }
      }
      write('')
      locationText('')
      request('')
    })
  }
  function context(i: Issue) {
    choose(i)
    popup('context')
    explain(i.text)
  }
  function action(kind: string) {
    if (kind === 'history') {
      popup('history')
      return
    }
    if (kind === 'research') {
      if (issue) void investigate(issue.id, w, crop)
      return
    }
    perform(async () => {
      const saved = await save()
      const latest = saved.rdis.find((x) => x.id === current)!
      if (kind === 'preview') {
        show([
          {
            url: fileUrl(latest.folio ? 'rdi' : 'preview', current),
            label: latest.folio || 'Vista previa · v' + latest.version,
            page: 1,
          },
        ])
        return
      }
      if (
        kind === 'sign' &&
        (!latest.content.question.trim() || !latest.content.subject.trim() || !latest.content.text.trim())
      )
        throw Error('Completa el asunto, la observación y la consulta formal antes de firmar.')
      if ((kind === 'sign' || kind === 'issue') && latest.alerts.length)
        throw Error('Cambió una fuente. Revisa las versiones antes de seguir.')
      popup(kind as Approval)
    })
  }
  function confirm(kind: Approval) {
    if (!r) return
    perform(async () => {
      const updated = await call(kind, {
        ...expected(r),
        ...(['close', 'return', 'justify'].includes(kind) ? { reason } : {}),
        ...(kind === 'justify' ? { currentIds: r.alerts.map((a) => a.current.id) } : {}),
      })
      const result = updated.rdis.find((x) => x.id === r.id)!
      editing(false)
      popup()
      notify(
        kind === 'sign'
          ? 'Firma registrada · ' + nextRole(result)
          : kind === 'issue'
            ? result.folio + ' emitida'
            : kind === 'return'
              ? 'Devuelta a ' + r.author.name
              : kind === 'close'
                ? 'Cerrada sin emisión'
                : 'Justificación registrada',
      )
      if (kind === 'issue') show([{ url: fileUrl('rdi', result.id), label: result.folio!, page: 1 }])
    })
  }
  function switchTo(kind: 'newSite' | 'site' | 'profile' | 'logout', id?: string) {
    perform(async () => {
      const saved = await save()
      const fresh = kind === 'newSite' ? await api(kind, { name: id }) : await call(kind, { id }, saved)
      if (kind === 'newSite') set(fresh)
      popup()
      if (kind === 'logout') return
      unsent.current.set(JSON.stringify([w.site.id, w.user.id]), { text, place, requestId })
      const cached = unsent.current.get(JSON.stringify([fresh.site.id, fresh.user.id]))
      write(cached?.text || '')
      locationText(cached?.place || '')
      request(cached?.requestId || '')
      setCrop(undefined)
      if (kind === 'site' || fresh.site?.id !== w.site.id || !fresh.rdis?.some((x) => x.id === current)) {
        groupIds([])
        go(kind === 'newSite' ? 'docs' : 'tasks')
      } else go('editor', current)
    })
  }
  function upload(d?: Doc) {
    documentToUpload(d)
    popup('upload')
  }
  function resume(i: Issue) {
    groupIds([i.id])
    go('research', i.id)
  }
  if (expired)
    return (
      <AccountAccess
        resume={w}
        accept={(result) => {
          if ('site' in result) {
            set(result)
            setExpired(false)
            setError('')
          }
        }}
      />
    )
  const errorBox = error && (
    <div className="notice warning" role="alert">
      <TriangleAlert />
      <span className="grow">{error}</span>
      <button className="icon" onClick={() => setError('')} aria-label="Cerrar aviso">
        <X />
      </button>
    </div>
  )
  const mine = issue && !issue.closed && (r ? task(r, w.user) : issue.authorId === w.user.id)
  const finding = issue?.finding
  const findings = issue && (
    <Findings
      issue={issue}
      activity={activity[issue.id] || []}
      show={show}
      context={() => context(issue)}
      busy={!!updating}
      readOnly={!mine}
      match={(id) => {
        const result = w.rdis.find((d) => d.id === id)
        if (result) show([{ url: fileUrl('rdi', id), page: 1, label: result.folio! }])
      }}
      limit={limits[issue.id]}
      error={updating ? undefined : progress[issue.id]}
      research={() => investigate(issue.id, w, crop)}
      actions={
        <>
          {crop && (
            <p className="muted">
              Recorte humano · pág. {crop.page}{' '}
              <button className="link" onClick={() => setCrop(undefined)}>
                Quitar
              </button>
            </p>
          )}
          {r && data && authorMode && finding && finding.outcome !== 'review' && !updating && !progress[issue.id] && (
            <button
              className="primary full"
              onClick={() => {
                propose(proposal(issue, data, finding))
                popup('changes')
              }}
            >
              <Check />
              Revisar propuesta
            </button>
          )}
        </>
      }
    />
  )
  const banner = (
    <span
      className={'mode ' + (local ? 'sim' : '')}
      title={manual ? 'Lectura manual de los PDF' : local ? 'Reglas locales sin inferencia' : w.model}
    >
      {local ? <WifiOff /> : <Sparkles />}
      {manual ? 'Sin IA' : local ? 'IA simulada' : 'Luna'} <i />
    </span>
  )
  return (
    <div className="shell">
      <aside className="rail">
        <Logo />
        <nav>
          {nav.map(([key, label, Icon]) => (
            <button
              key={key}
              title={label}
              onClick={() => navTo(key)}
              className={
                view === key ||
                (view === 'research' && key === 'new') ||
                (view === 'editor' && key === 'list')
                  ? 'selected'
                  : ''
              }
            >
              <Icon />
              <span>{label}</span>
              {key === 'tasks' && todo > 0 && <small>{todo}</small>}
            </button>
          ))}
        </nav>
        <div className="recents">
          {w.rdis.length > 0 && <div className="caption">RDI recientes</div>}
          {w.rdis.slice(0, 4).map((d) => (
            <button key={d.id} onClick={() => open(d)}>
              <FileText />
              <span>
                <b>{d.folio || d.content.subject || 'Borrador'}</b>
                <small>{d.folio ? d.content.subject : when(d.updatedAt)}</small>
              </span>
            </button>
          ))}
        </div>
        <div className="railfoot">
          <button onClick={() => popup('help')}>
            <CircleHelp />
            Guía de uso
          </button>
          <div className="modecard">
            <span>
              <i />
              {credentials ? 'Obra local' : w.account ? 'Supabase Auth' : 'Supabase Cloud'}
            </span>
            <small>{w.mode !== 'supabase' ? 'Datos en este equipo' : 'Sesión individual'}</small>
          </div>
        </div>
      </aside>
      <div className="surface">
        <header>
          <button className="site" aria-label="Elegir obra" onClick={() => popup('site')}>
            <Building2 />
            <span title={w.site.name}>{w.site.name}</span>
            <ChevronDown />
          </button>
          <div className="grow" />
          {banner}
          {canManage && (
            <button className={'link ' + styles.teamButton} onClick={() => popup('profile')}>
              <UsersRound /> Equipo
            </button>
          )}
          <button
            className="user"
            aria-label={credentials ? 'Cambiar perfil' : 'Mi cuenta'}
            onClick={() => popup('profile')}
          >
            <Avatar user={w.user} />
            <span>
              <b>{w.user.name}</b>
              <small>{roles[role]}</small>
            </span>
            <ChevronDown />
          </button>
        </header>
        <div className="mobilecontext">
          {roles[role]} · {credentials ? 'Obra local' : 'Supabase'}
          <button className="icon" aria-label="Guía de uso" onClick={() => popup('help')}>
            <CircleHelp />
          </button>
        </div>
        <main aria-busy={busy}>
          {view === 'new' ? (
            <div className="hero">
              <Building />
              <div>
                <span className="eyebrow">Investigación técnica</span>
                <h1>{title}</h1>
                <p id="observation-hint">
                  Cuenta qué encontraste, dónde y qué impide avanzar. Luna revisará los documentos de la obra.
                </p>
              </div>
            </div>
          ) : (
            <div className="pagehead">
              {view === 'editor' && (
                <button
                  className="link"
                  onClick={() =>
                    navTo(issues.some((i) => i.id === r?.issueId) ? 'research' : 'list', r?.issueId)
                  }
                >
                  <ArrowLeft />
                  {issues.some((i) => i.id === r?.issueId) ? 'Volver a la investigación' : 'Registro de RDI'}
                </button>
              )}
              <div className="heading">
                <h1>{title}</h1>
                <div className="bar">
                  {view === 'docs' && (
                    <button
                      className="link template-link"
                      onClick={() => popup('format')}
                      aria-label="Plantilla de RDI"
                      title="Plantilla de RDI"
                    >
                      <FileText />
                      <span>Plantilla de RDI</span>
                    </button>
                  )}
                  <button
                    className="icon"
                    title="Actualizar ficha"
                    aria-label="Actualizar"
                    onClick={() =>
                      perform(async () => {
                        await save()
                        await call()
                        notify('Información actualizada')
                      })
                    }
                  >
                    <RefreshCw />
                  </button>
                  {view === 'research' && (
                    <button className="secondary" onClick={() => navTo('new')}>
                      <Plus />
                      Nueva
                    </button>
                  )}
                </div>
              </div>
              {view === 'research' && (
                <p>
                  {issues.length === 1
                    ? 'Revisa la interpretación y decide cómo continuar.'
                    : issues.length + ' problemas detectados. Revisa cada uno antes de crear su RDI.'}
                </p>
              )}
            </div>
          )}
          {!dialog && errorBox}
          {view === 'new' && (
            <div className={'columns home ' + (visible ? '' : 'nolib')}>
              <div className="stack">
                <section className="box inputbox">
                  <div className="heading">
                    <h2>
                      <PencilLine />
                      <label htmlFor="field-observation">Observación de terreno</label>
                    </h2>
                    <span className="muted counter">{text.length} / 5000</span>
                  </div>
                  <div className="observation">
                    <textarea
                      id="field-observation"
                      aria-describedby="observation-hint"
                      required
                      maxLength={5000}
                      placeholder="Al replantear la puerta del baño medimos 85 cm de vano. El plano indica 90 cm y tenemos que encargar el marco."
                      value={text}
                      onChange={(e) => {
                        write(e.target.value)
                        request('')
                      }}
                    />
                    <div className="bar wrap">
                      <button
                        className="subtle"
                        onClick={() => {
                          popup('place')
                          explain(place)
                        }}
                      >
                        <MapPin />
                        {place || 'Agregar ubicación'}
                      </button>
                      {!visible && (
                        <button className="subtle" onClick={() => library(true)}>
                          <PanelRightOpen />
                          Ver documentos
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="actions">
                    <button
                      className={role === 'admin' ? 'primary' : 'secondary'}
                      disabled={!text.trim() || busy}
                      onClick={() => start(false)}
                    >
                      <Search />
                      Investigar antecedentes
                    </button>
                    {role !== 'admin' && (
                      <button className="primary" disabled={!text.trim() || busy} onClick={() => start(true)}>
                        <FilePlus2 />
                        Crear borrador ahora
                      </button>
                    )}
                  </div>
                </section>
                {!w.examples && (
                  <div className="analysis-note">
                    {local ? <WifiOff /> : <Sparkles />}
                    <p>
                      {local
                        ? 'En modo local puedes redactar y consultar el historial. La lectura de los PDF requiere activar Luna.'
                        : 'Luna recibe tu relato, fragmentos y vistas de los PDF. Una segunda lectura puede volver a consultar esos respaldos. Usa solo información autorizada.'}
                    </p>
                  </div>
                )}
              </div>
              {visible && (
                <Library
                  docs={w.docs}
                  open={(d) => show([docItem(d)])}
                  more={() => navTo('docs')}
                  hide={() => library(false)}
                />
              )}
            </div>
          )}
          {view === 'research' && issue && (
            <Interview
              w={w}
              issues={issues}
              active={issue}
              select={(id) => {
                select(id)
                setCrop(undefined)
                if (window.innerWidth < 960) document.getElementById('evidence')?.scrollIntoView()
              }}
              open={open}
              context={context}
              create={(id) => perform(() => create(id))}
              dismiss={(i) => {
                choose(i)
                popup('dismiss')
              }}
            >
              {findings}
            </Interview>
          )}
          {view === 'editor' && r && data && (
            <Editor
              key={r.id + '-' + role}
              w={w}
              r={r}
              data={data}
              change={change}
              edit={() => editing(true)}
              editable={authorMode && (edit || r.state === 'draft' || r.state === 'returned')}
              show={show}
              act={action}
              save={() =>
                perform(async () => {
                  await save()
                  notify('Cambios guardados')
                })
              }
              dirty={dirty}
              enabled={!busy}
            >
              {findings}
            </Editor>
          )}
          {(view === 'tasks' || view === 'list') && (
            <List key={view} w={w} tasks={view === 'tasks'} open={open} resume={resume} />
          )}
          {view === 'docs' && <Docs key={w.site.id} w={w} open={show} upload={upload} />}
        </main>
      </div>
      {busy && (
        <div className="loading" role="status">
          <LoaderCircle className="spin" />
          Procesando…
        </div>
      )}
      {notice && (
        <div className="toast" role="status">
          <Check />
          {notice}
        </div>
      )}
      {dialog && (
        <Modal
          wide={dialog === 'viewer' || dialog === 'upload' || dialog === 'template'}
          close={() => {
            if (!bulkBusy && !(dialog === 'template' && busy)) popup()
          }}
          title={
            {
              ...labels,
              help: 'Guía de uso',
              format: 'Plantilla de RDI',
              template: 'Plantilla de la empresa',
              upload: doc ? 'Nueva revisión' : 'Cargar documentos',
              profile: credentials ? 'Cambiar perfil' : 'Mi cuenta',
              site: 'Elegir obra',
              changes: 'Revisar propuesta',
              history: 'Versiones y aprobaciones',
              context: 'Aportar contexto',
              viewer: items.length > 1 ? 'Comparar documentos' : items[0]?.label || 'Visor',
              place: 'Ubicación de la observación',
              dismiss: 'Cerrar investigación',
              conflict: 'Hay cambios en otra sesión',
            }[dialog]
          }
        >
          {errorBox}
          {dialog === 'viewer' && (
            <div className="viewer">
              <Viewer
                items={items}
                onCrop={
                  mine && ['research', 'editor'].includes(view)
                    ? (selection) => {
                        setCrop(selection)
                        popup()
                        notify('Recorte humano seleccionado para la investigación')
                        if (issue) void investigate(issue.id, w, selection)
                      }
                    : undefined
                }
              />
            </div>
          )}
          {dialog === 'profile' && (
            <>
              {credentials ? (
                <>
                  <p>Los cambios del borrador se guardan antes de cambiar de cuenta.</p>
                  {w.members.map((m) => (
                    <button className="listrow" key={m.id} onClick={() => switchTo('profile', m.id)}>
                      <Avatar user={m} />
                      <span className="grow">
                        <b>{m.name}</b>
                        <small>{roles[m.role]}</small>
                      </span>
                      {w.user.id === m.id ? <Check /> : <ChevronRight />}
                    </button>
                  ))}
                </>
              ) : (
                <>
                  <p>
                    {w.user.name} · {roles[role]}
                    {w.account && <small>{w.account.email}</small>}
                  </p>
                  <button className="secondary" onClick={() => switchTo('logout')}>
                    <LogOut />
                    Cerrar sesión
                  </button>
                  {canManage && (
                    <Team
                      w={w}
                      busy={busy}
                      assign={(form) => {
                        const data = Object.fromEntries(new FormData(form))
                        perform(async () => {
                          await save()
                          await call('assignMember', { ...data, canUpload: data.canUpload === 'on' })
                          form.reset()
                        })
                      }}
                      cancel={(email) =>
                        perform(async () => {
                          await call('cancelMember', { email })
                        })
                      }
                      change={(id, role, canUpload) =>
                        perform(async () => {
                          await save()
                          await call('changeMember', { id, role, canUpload })
                        })
                      }
                    />
                  )}
                </>
              )}
              <p className="notice">
                {local ? 'Sin conexión externa' : w.model + ' · Análisis en línea'} ·{' '}
                {w.mode !== 'supabase' ? 'PGlite local' : 'Supabase Cloud'}
              </p>
            </>
          )}
          {dialog === 'site' &&
            w.sites.map((s) => (
              <button className="listrow" key={s.id} onClick={() => switchTo('site', s.id)}>
                <Building2 />
                <span className="grow">{s.name}</span>
                {s.id === w.site.id && <Check />}
              </button>
            ))}
          {dialog === 'site' && w.account?.canCreate && (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault()
                switchTo('newSite', String(new FormData(e.currentTarget).get('name')))
              }}
            >
              <h3>Crear otra obra</h3>
              <SiteName />
              <button className="primary" disabled={busy}>
                <Plus /> Crear obra
              </button>
            </form>
          )}
          {dialog === 'help' && (
            <>
              <h3>De la observación al PDF</h3>
              <ol>
                <li>Selecciona la obra y registra una duda. Si son varias, revisa los casos uno por uno.</li>
                <li>
                  Abre el borrador o investiga los antecedentes. Contrasta las láminas y acepta solo los
                  cambios que correspondan.
                </li>
                <li>
                  Revisa el documento antes de firmar. Desde terreno pasa a oficina técnica. La administración
                  da la aprobación final.
                </li>
                <li>
                  Exporta el PDF para asignar el folio. No se envían correos ni se registra una respuesta
                  externa.
                </li>
              </ol>
              {credentials && (
                <p>
                  Cambia de perfil desde el menú de usuario. Los tres perfiles comparten los documentos de
                  esta obra en el equipo.
                </p>
              )}
              <p className="notice">
                {local
                  ? 'Sin conexión externa. Puedes revisar los PDF manualmente.'
                  : w.model + ' · Solo documentos autorizados para el proveedor configurado'}
              </p>
            </>
          )}
          {dialog === 'format' && (
            <section className="stack">
              <div className="grow">
                <p>
                  {w.template
                    ? w.template.name + ' · ' + writingStyles[w.template.style]
                    : 'Formato de RDI Facil'}
                </p>
                <small>
                  {w.template
                    ? 'Para nuevas investigaciones. Las anteriores conservan su formato.'
                    : 'La plantilla de empresa es opcional.'}
                </small>
              </div>
              {role === 'admin' && (
                <div className="bar wrap">
                  {w.template && (
                    <button
                      className="link"
                      disabled={busy}
                      onClick={() => {
                        if (
                          window.confirm(
                            '¿Volver al formato de RDI Facil para las próximas investigaciones? Las anteriores conservarán su plantilla.',
                          )
                        )
                          perform(async () => {
                            await call('standard', { previous: w.template!.id })
                            notify('Formato de RDI Facil activado')
                          })
                      }}
                    >
                      Usar formato estándar
                    </button>
                  )}
                  <button className="secondary" disabled={busy} onClick={() => popup('template')}>
                    {w.template ? 'Reemplazar plantilla' : 'Subir plantilla'}
                  </button>
                </div>
              )}
            </section>
          )}
          {dialog === 'template' && role === 'admin' && (
            <TemplateEditor
              busy={busy}
              save={(form) =>
                perform(async () => {
                  form.set('previous', w.template?.id ?? '')
                  await call('template', form)
                  popup()
                  notify('Plantilla activa para nuevas investigaciones')
                })
              }
            />
          )}
          {dialog === 'upload' && (
            <BulkUpload
              previous={doc}
              docs={w.docs}
              upload={async (form) => {
                try {
                  await call('upload', form)
                } catch (e) {
                  if ((e as { status?: number }).status === 401) setExpired(true)
                  throw e
                }
              }}
              done={() => {
                popup()
                notify(doc ? 'Nueva revisión disponible' : 'Carga completada')
              }}
              busyChanged={setBulkBusy}
            />
          )}
          {(dialog === 'context' || dialog === 'place') && (
            <div className="stack">
              {dialog === 'context' && target?.finding?.outcome === 'missing' && (
                <div className="highlight missing">
                  <b>Para continuar la revisión</b>
                  <p id="context-request">{target.finding.pending || target.finding.question}</p>
                </div>
              )}
              <label className="field">
                {dialog === 'place' ? 'Torre, piso, recinto o ejes' : 'Observación completa de este problema'}
                <textarea
                  aria-describedby={
                    dialog === 'place'
                      ? undefined
                      : target?.finding?.outcome === 'missing'
                        ? 'context-request context-hint'
                        : 'context-hint'
                  }
                  value={reason}
                  maxLength={dialog === 'place' ? 300 : 5000}
                  placeholder={dialog === 'place' ? 'Indica el sector de la obra' : ''}
                  onChange={(e) => explain(e.target.value)}
                  rows={5}
                />
              </label>
              {dialog === 'place' ? (
                <button
                  className="primary"
                  onClick={() => {
                    locationText(reason.trim())
                    request('')
                    popup()
                  }}
                >
                  Guardar ubicación
                </button>
              ) : (
                <>
                  <small id="context-hint">
                    Agrega el dato al relato original. Si incluyes medidas, distingue lo que mediste en obra
                    de lo que indica el plano.
                  </small>
                  <button
                    className="primary"
                    disabled={busy || !reason.trim()}
                    onClick={() =>
                      perform(async () => {
                        const saved = await save()
                        const next = await call('context', { id: target!.id, text: reason }, saved)
                        popup()
                        setCrop(undefined)
                        void investigate(target!.id, next)
                      })
                    }
                  >
                    Actualizar y volver a investigar
                  </button>
                </>
              )}
            </div>
          )}
          {dialog === 'dismiss' && (
            <>
              <p>Se cerrará «{target?.subject}» sin crear una RDI ni asignar folio.</p>
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  perform(async () => {
                    await call('dismiss', { id: target!.id })
                    popup()
                  })
                }
              >
                Confirmar cierre
              </button>
            </>
          )}
          {dialog === 'history' && r && <Versions r={r} />}
          {dialog === 'changes' && data && proposed && (
            <>
              <p>Compara los campos propuestos con el borrador. Tu asunto se conserva.</p>
              <Diff
                onlyChanges
                before={data}
                after={proposed}
                skip={(k) => propose({ ...proposed, [k]: data[k] })}
              />
              {same(data, proposed) && <p>Sin cambios por incorporar.</p>}
              <div className="actions sticky">
                <button className="secondary" onClick={() => popup()}>
                  Cancelar
                </button>
                <button
                  className="primary"
                  disabled={busy || same(data, proposed)}
                  onClick={() =>
                    perform(async () => {
                      if (!r) return
                      if (draft && draft.version !== r.version) {
                        popup('conflict')
                        return
                      }
                      await call('save', { ...expected(r), content: proposed })
                      update(undefined)
                      popup()
                      notify('Propuesta incorporada y guardada')
                    })
                  }
                >
                  Aceptar propuesta
                </button>
              </div>
            </>
          )}
          {dialog === 'conflict' && data && r && (
            <>
              <p>
                Compara tu edición con la versión guardada. Copia los datos que quieras recuperar antes de
                cargarla.
              </p>
              <Diff before={r.content} after={data} onlyChanges />
              <button
                className="secondary"
                onClick={() => {
                  update(undefined)
                  popup()
                }}
              >
                Cargar versión guardada
              </button>
            </>
          )}
          {dialog in labels && r && (
            <>
              <h3>
                {r.content.subject} · v{r.version}
              </h3>
              {dialog === 'sign' && (
                <>
                  <p>
                    {w.user.name}, tu aprobación interna quedará asociada a esta versión como{' '}
                    {roles[role].toLowerCase()}.
                  </p>
                  <p className="notice">{r.content.question}</p>
                  {!r.content.sources.length && (
                    <p className="notice warning">Esta consulta no contiene respaldos verificados.</p>
                  )}
                  {r.versions.length > 1 && (
                    <details>
                      <summary>Ver cambios de esta versión</summary>
                      <Diff before={r.versions.at(-2)} after={r.content} onlyChanges />
                    </details>
                  )}
                </>
              )}
              {dialog === 'issue' && (
                <p>
                  Se asignará un folio y el PDF quedará inmutable en el registro de esta obra. La emisión no
                  envía correos.
                </p>
              )}
              {dialog === 'close' && <p>Se conservará el historial interno sin asignar un folio.</p>}
              {dialog === 'return' && (
                <p>
                  El documento volverá a {r.author.name}. Después de la corrección se reiniciarán las
                  aprobaciones.
                </p>
              )}
              {dialog === 'justify' && (
                <p>
                  Confirma que revisaste{' '}
                  {r.alerts.map((a) => a.current.code + ' rev. ' + a.current.rev).join(', ')} y explica por
                  qué mantienes la referencia anterior.
                </p>
              )}
              {!['sign', 'issue'].includes(dialog) && (
                <label className="field">
                  Motivo
                  <textarea
                    rows={4}
                    value={reason}
                    maxLength={5000}
                    onChange={(e) => explain(e.target.value)}
                  />
                </label>
              )}
              <div className="actions sticky">
                <button className="secondary" onClick={() => popup()}>
                  Cancelar
                </button>
                <button
                  className="primary"
                  disabled={busy || (!reason.trim() && !['sign', 'issue'].includes(dialog))}
                  onClick={() => confirm(dialog as Approval)}
                >
                  {labels[dialog as Approval]}
                </button>
              </div>
            </>
          )}
        </Modal>
      )}
    </div>
  )
}
