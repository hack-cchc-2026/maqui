'use client'

import { displayRevision } from '../lib/revision'
import { useState, useRef, useEffect } from 'react'
import dynamic from 'next/dynamic'
import {
  ArrowLeft,
  Database,
  ChevronDown,
  Check,
  FilePlus2,
  FileText,
  FolderOpen,
  Building2,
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
} from 'lucide-react'
import {
  roles,
  canReviewInOffice,
  officePrepares,
  type Doc,
  type Rdi,
  type Workspace,
  type Issue,
  type Content,
  type Crop,
  type ClosedRecord,
} from '@/lib/types'
import { type Item, Modal, Avatar, task, docItem, fileUrl, Library, when, nextRole } from './common'
import { PrecedenceNotice, Interview, Findings, Versions, Diff, Editor, List } from './cases'
import { documentSources } from '@/lib/precedence'
import { dateOnly, priorities } from '@/lib/rdi-form'
import { FollowForm } from './RdiForm'
import Building from './Building'
import { DocumentEditor, ConfirmRemoval } from './DocumentEditor'
import { Docs } from './Documents'
import { styles as writingStyles } from '@/lib/template'
import { Access, SiteName, Team } from './Account'
import { SiteSetup, type Setup } from './SiteSetup'

const Inspector = dynamic(() => import('./Inspector'), {
  ssr: false,
  loading: () => <p role="status">Abriendo base de datos…</p>,
})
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
type Result = Workspace & { ids?: string[]; focus?: string; createdFromProposal?: true }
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
  | 'forward'
  | 'format'
  | 'template'
  | 'editDocument'
  | 'upload'
  | 'profile'
  | 'inspector'
  | 'site'
  | 'follow'
  | 'history'
  | 'context'
  | 'viewer'
  | 'place'
  | 'dismiss'
  | 'conflict'
const readyToSign = (c: Content) => Boolean(c.question.trim() && c.subject.trim() && c.text.trim())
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
            signal: AbortSignal.timeout(action === 'analyze' ? 210_000 : 140_000),
          }
        : { cache: 'no-store' },
    )
  } catch {
    if (action === 'cropDraft' || action === 'cropFinding')
      throw Error('Se perdió la conexión. Tu selección sigue aquí. Vuelve a guardar el recorte.')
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

// Only follow a task link after authentication and membership checks.
async function taskWorkspace(data: Initial): Promise<Initial> {
  const id = new URLSearchParams(location.search).get('tareas')
  if (
    id &&
    'site' in data &&
    data.mode === 'account' &&
    id !== data.site.id &&
    data.sites.some((site) => site.id === id)
  ) {
    return api('site', { id }, data)
  }
  return data
}

export default function Page() {
  const [w, setW] = useState<Initial>()
  const [error, setError] = useState('')
  const [login, setLogin] = useState(false)
  useEffect(() => {
    let live = true
    api()
      .then(taskWorkspace)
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
        accept(resume ? result : await taskWorkspace(result))
      }}
      register={async (data) => {
        await api('signup', data)
      }}
      create={async (data) => accept(await authenticated(api('newSite', data)))}
      refresh={async () => {
        const result = await authenticated(api())
        accept(await taskWorkspace(result))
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

function initialScreen(w: Workspace): { view: View; id?: string; warning?: string } {
  const params = new URLSearchParams(location.search)
  if (w.mode === 'account' && params.has('tareas')) {
    if (params.get('tareas') !== w.site.id)
      return { view: 'tasks', warning: 'Esta cuenta no tiene acceso a la obra del aviso.' }
    if (!params.has('rdi')) return { view: 'tasks' } // Earlier notifications linked to the task list.
    const record = w.rdis.find((item) => item.id === params.get('rdi'))
    // An administrative draft can return to Office in the very same version.
    // The event distinguishes the current assignment from its earlier round.
    const assignment = record?.events.findLastIndex((e) =>
      ['Firma', 'Derivación a Oficina Técnica', 'Devolución'].includes(e.action),
    )
    if (
      record &&
      (record.state === 'office' || record.state === 'admin' || record.state === 'returned') &&
      (!params.has('evento') ||
        (assignment !== undefined && assignment >= 0 && String(assignment) === params.get('evento'))) &&
      record.state === params.get('etapa') &&
      String(record.version) === params.get('v') &&
      task(record, w.user) &&
      !record.signatures.some((s) => s.by.id === w.user.id)
    ) {
      return { view: 'editor', id: record.id }
    }
    return {
      view: 'tasks',
      warning:
        'El borrador del aviso ya no está pendiente de tu revisión en esa etapa o versión. Revisa tus tareas actuales.',
    }
  }
  if (w.mode !== 'supabase' && w.user.role !== 'field' && !w.docs.length && !w.issues.length)
    return { view: 'docs' }
  return { view: w.user.role === 'admin' ? 'tasks' : 'new' }
}

function Desk({ initial }: { initial: Workspace }) {
  const [w, set] = useState(initial)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [expired, setExpired] = useState(false)
  const canManage = w.mode === 'account' && w.user.role === 'admin'
  const canInspect = canManage && w.account?.canInspect === true && location.hostname === '127.0.0.1'
  useEffect(() => {
    const url = new URL(location.href)
    if (url.searchParams.has('tareas')) {
      for (const key of ['tareas', 'rdi', 'v', 'etapa', 'evento']) url.searchParams.delete(key)
      history.replaceState(history.state, '', url)
    }
  }, [])
  const [entry] = useState(() => initialScreen(initial))
  const [view, setView] = useState<View>(entry.view)
  const [error, setError] = useState(entry.warning ?? '')
  const [notice, notify] = useState('')
  const [busy, setBusy] = useState(false)
  const [dialog, modal] = useState<Dialog>()
  const [removal, setRemoval] = useState<ClosedRecord>()
  const [visible, library] = useState(true)
  const [text, write] = useState('')
  const [place, locationText] = useState('')
  const [requestId, request] = useState('')
  const [group, groupIds] = useState<string[]>([])
  const [current, select] = useState(entry.id ?? '')
  const [edit, editing] = useState(false)
  const [draft, update] = useState<{ id: string; version: number; content: Content }>()
  const [doc, documentToUpload] = useState<Doc>()
  const [items, files] = useState<Item[]>([])
  const [target, choose] = useState<Issue>()
  const [reason, explain] = useState('')
  const [priority, setPriority] = useState('')
  const [requiredDate, setRequiredDate] = useState('')
  const [limits, setLimits] = useState<Record<string, string | undefined>>({})
  const [progress, run] = useState<Record<string, string>>({})
  const [activity, report] = useState<Record<string, string[]>>({})
  const requestLock = useRef(false)
  const unsent = useRef(new Map<string, { text: string; place: string; requestId: string }>())
  const role = w.user.role
  const r = w.rdis.find((d) => d.id === current)
  const issue = w.issues.find((i) => i.id === (r?.issueId || current))
  const issues = group.map((id) => w.issues.find((i) => i.id === id)).filter((i): i is Issue => !!i)
  const data = draft && draft.id === r?.id ? draft.content : r?.content
  const returnToOffice = r?.author.role === 'admin' && role === 'admin'
  const dirty = !!r && !!draft && draft.id === r.id && !same(r.content, draft.content)
  const authorMode =
    !!r &&
    task(r, w.user) &&
    (r.state === 'draft' || r.state === 'returned' || officePrepares(r) || role === 'admin')
  const updating = issue && progress[issue.id] === 'busy'
  const todo = w.rdis.filter((x) => task(x, w.user)).length
  const credentials = w.mode === 'demo'
  const local = w.ai === 'demo'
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
    if (d === 'issue') {
      setPriority('')
      setRequiredDate('')
    }
    explain('')
  }
  function show(list: Item[]) {
    const sources = data?.sources ?? issue?.finding?.sources
    const editable = r ? authorMode && (r.state !== 'approved' || edit) : mine && view === 'research'
    files(
      list.map((item) => {
        const index = item.source && sources?.indexOf(item.source)
        return editable && !updating && index !== undefined && index >= 0
          ? { ...item, sourceIndex: index }
          : item
      }),
    )
    popup('viewer')
  }
  function saveCrop(selection: Crop, index: number) {
    perform(async () => {
      if (!issue) throw Error('Abre la evidencia desde la investigación o el borrador.')
      const currentSource = (data?.sources ?? issue.finding?.sources)?.[index]
      if (
        !currentSource ||
        !items.some((item) => item.sourceIndex === index && item.source === currentSource)
      )
        throw Error('La evidencia cambió. Cierra el visor y vuelve a abrirla.')
      const payload = { ...selection, index }
      if (r) {
        if (!authorMode || (dirty && draft?.version !== r.version))
          throw Error('Actualiza la ficha antes de recortar.')
        const fresh = await call('cropDraft', { ...expected(r), ...payload })
        const updated = fresh.rdis.find((x) => x.id === r.id)!
        // Preserve local form edits without signing or submitting them with the crop.
        update(
          dirty && data
            ? { id: r.id, version: updated.version, content: { ...data, sources: updated.content.sources } }
            : undefined,
        )
      } else {
        const f = issue.finding
        if (!f) throw Error('Actualiza la investigación antes de recortar.')
        await call('cropFinding', {
          id: issue.id,
          attemptId: f.attemptId ?? null,
          previous: f.sources[index]?.manualRect ?? null,
          ...payload,
        })
      }
      popup()
      notify(r ? 'Recorte guardado en el borrador' : 'Recorte guardado en la evidencia')
    })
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
            const latest = fresh.rdis.find((x) => x.id === r?.id)
            if (
              dirty &&
              (latest?.version !== draft?.version ||
                latest?.state !== r?.state ||
                !latest ||
                !task(latest, fresh.user))
            )
              modal('conflict')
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
    if (r.version !== draft?.version || !authorMode) {
      popup('conflict')
      throw Error('Cambió la versión o el responsable. Compara los cambios antes de seguir.')
    }
    const next = await call('save', { ...expected(r), content: data })
    update(undefined)
    return next
  }
  function expected(record: Rdi) {
    return { id: record.id, version: record.version, state: record.state }
  }
  async function investigate(id: string, from = w, retryVerification?: string) {
    setLimits((prev) => ({ ...prev, [id]: undefined }))
    report((p) => ({ ...p, [id]: [] }))
    run((p) => ({ ...p, [id]: 'busy' }))
    try {
      const fresh = await api(
        'analyze',
        { id, attemptId: crypto.randomUUID(), retryVerification },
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
  function prefill(i: Issue) {
    const f = i.finding
    return !progress[i.id] && f?.verified && f.outcome === 'new' ? f.attemptId : undefined
  }
  async function create(observation: Issue, forward = false) {
    const { id } = observation
    const attemptId = prefill(observation)
    const result = await call('create', { id, forward: forward || undefined, attemptId })
    go('editor', result.focus)
    if (forward) notify('RDI derivada a Oficina Técnica')
    else if (attemptId && result.createdFromProposal) {
      const created = result.rdis.find((item) => item.id === result.focus && item.issueId === id)
      if (
        created &&
        created.state === 'draft' &&
        task(created, result.user) &&
        !created.alerts.length &&
        created.content.sources.length &&
        readyToSign(created.content)
      ) {
        popup(result.user.role === 'admin' ? 'forward' : 'sign')
      } else notify('Borrador creado. Revisa los datos y la vigencia de las fuentes antes de continuar.')
    }
  }
  function forward() {
    if (!issue) return
    perform(async () => {
      if (!r) return create(issue, true)
      await call('forward', expected(r))
      editing(false)
      popup()
      notify('RDI derivada a Oficina Técnica')
    })
  }
  function startResearch() {
    if (!text.trim() || busy) return
    perform(async () => {
      const rid = requestId || crypto.randomUUID()
      request(rid)
      const fresh = await call('split', { text: [place, text].filter(Boolean).join('. '), requestId: rid })
      const ids = fresh.ids!
      groupIds(ids)
      go('research', ids[0])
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
  function askRemoval(record?: ClosedRecord) {
    setError('')
    setRemoval(record)
  }
  function action(kind: string) {
    if (kind === 'deleteClosed') {
      askRemoval(w.closedRecords?.find((c) => c.rdiId === r?.id))
      return
    }
    if (kind === 'follow') {
      popup('follow')
      return
    }
    if (kind === 'history') {
      popup('history')
      return
    }
    if (kind === 'research') {
      if (issue) void investigate(issue.id)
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
      if (kind === 'sign' && !readyToSign(latest.content))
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
        ...(kind === 'issue' ? { emission: { priority, required: requiredDate } } : {}),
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
              ? 'Devuelta a ' + (returnToOffice ? 'Oficina Técnica' : r.author.name)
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
      research={() => investigate(issue.id)}
      retryVerification={(attemptId) => investigate(issue.id, w, attemptId)}
      createActions={
        view === 'research' &&
        mine &&
        (finding || progress[issue.id]) &&
        !updating &&
        !w.rdis.some((d) => d.issueId === issue.id) && (
          <div className="actions create-rdi">
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => perform(() => create(issue))}
            >
              <FilePlus2 aria-hidden="true" />
              {finding?.outcome === 'new' && !progress[issue.id] ? 'Crear RDI' : 'Crear RDI igualmente'}
            </button>
            {role === 'admin' && (
              <button type="button" className="secondary" disabled={busy} onClick={() => popup('forward')}>
                Derivar a Oficina Técnica
              </button>
            )}
          </div>
        )
      }
      draftSources={data?.sources}
    />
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
      </aside>
      <div className="surface">
        <header>
          <button className="site" aria-label="Elegir obra" onClick={() => popup('site')}>
            <Building2 />
            <span title={w.site.name}>{w.site.name}</span>
            <ChevronDown />
          </button>
          <div className="grow" />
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
        <div className="mobilecontext">{roles[role]}</div>
        <main aria-busy={busy}>
          {view === 'new' ? (
            <div className="hero">
              <Building />
              <div>
                <h1>{title}</h1>
                <p id="observation-hint">Describe qué encontraste y qué necesitas aclarar.</p>
              </div>
            </div>
          ) : (
            <div className={view === 'research' ? 'pagehead research-head' : 'pagehead'}>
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
              {view === 'research' && (!updating || issues.length > 1) && (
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
                <form
                  className="box inputbox"
                  onSubmit={(event) => {
                    event.preventDefault()
                    startResearch()
                  }}
                >
                  <h2>
                    <PencilLine />
                    <label htmlFor="field-observation">Observación de terreno</label>
                  </h2>
                  <div className="observation">
                    <textarea
                      id="field-observation"
                      aria-describedby="observation-hint"
                      required
                      maxLength={5000}
                      placeholder="Ejemplo: El vano de la puerta mide 85 cm y el plano indica 90 cm. ¿Qué medida usamos para pedir el marco?"
                      value={text}
                      onChange={(e) => {
                        write(e.target.value)
                        request('')
                      }}
                    />
                    <div className="bar wrap">
                      <button
                        type="button"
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
                        <button type="button" className="subtle" onClick={() => library(true)}>
                          <PanelRightOpen />
                          Ver documentos
                        </button>
                      )}
                      <span className="muted counter">{text.length} / 5000</span>
                    </div>
                  </div>
                  <div className="observation-actions">
                    <button type="submit" className="primary" disabled={!text.trim() || busy}>
                      <Search aria-hidden="true" />
                      Investigar antecedentes
                    </button>
                  </div>
                </form>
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
                if (window.innerWidth < 960) document.getElementById('evidence')?.scrollIntoView()
              }}
              open={open}
              context={context}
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
              editable={
                authorMode &&
                (edit ||
                  r.state === 'draft' ||
                  r.state === 'returned' ||
                  (officePrepares(r) && r.author.role === 'admin'))
              }
              show={show}
              act={action}
              save={() =>
                perform(async () => {
                  await save()
                  notify('Cambios guardados')
                })
              }
              dirty={dirty}
              investigating={!!updating}
              enabled={!busy}
            >
              {findings}
            </Editor>
          )}
          {(view === 'tasks' || view === 'list') && (
            <List key={view} w={w} tasks={view === 'tasks'} open={open} resume={resume} remove={askRemoval} />
          )}
          {view === 'docs' && (
            <Docs
              key={w.site.id}
              w={w}
              open={show}
              upload={upload}
              edit={(d) => {
                documentToUpload(d)
                popup('editDocument')
              }}
            />
          )}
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
          wide={dialog === 'inspector' || dialog === 'viewer' || dialog === 'upload' || dialog === 'template'}
          close={() => {
            if (
              !bulkBusy &&
              !(
                (dialog === 'template' ||
                  dialog === 'follow' ||
                  dialog === 'viewer' ||
                  dialog === 'editDocument') &&
                busy
              )
            )
              popup()
          }}
          title={
            {
              ...labels,
              forward: 'Derivar a Oficina Técnica',
              return: returnToOffice ? 'Devolver a Oficina Técnica' : labels.return,
              format: 'Plantilla de RDI',
              template: 'Plantilla de la empresa',
              editDocument: 'Editar documento',
              upload: doc ? 'Nueva revisión' : 'Cargar documentos',
              profile: credentials ? 'Cambiar perfil' : 'Mi cuenta',
              inspector: 'Base de datos',
              site: 'Elegir obra',
              follow: 'Respuesta y seguimiento',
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
              <Viewer items={items} onCrop={saveCrop} saving={busy} />
            </div>
          )}
          {dialog === 'inspector' && canInspect && <Inspector key={w.site.id} site={w.site} />}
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
                  {canInspect && (
                    <button className="secondary" onClick={() => popup('inspector')}>
                      <Database aria-hidden="true" /> Base de datos
                    </button>
                  )}{' '}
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
          {dialog === 'editDocument' && doc && (
            <DocumentEditor
              doc={doc}
              docs={w.docs}
              records={w.closedRecords ?? []}
              removeRecord={askRemoval}
              busy={busy}
              close={() => popup()}
              submit={(action, body) =>
                perform(async () => {
                  await call(action, body)
                  popup()
                  notify(action === 'deleteDocument' ? 'Revisión eliminada' : 'Documento actualizado')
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
          {dialog === 'follow' && r && (
            <FollowForm
              r={r}
              busy={busy}
              submit={(follow, events) =>
                perform(async () => {
                  await call('follow', { id: r.id, events, follow })
                  popup()
                  notify('Seguimiento guardado · Se conserva la emisión original')
                })
              }
            />
          )}
          {dialog === 'history' && r && <Versions r={r} />}
          {dialog === 'forward' && issue && (
            <>
              <h3>{r?.content.subject || finding?.subject || issue.subject}</h3>
              {(r ? !r.content.question.trim() : !prefill(issue)) && (
                <p className="notice warning">
                  Se derivará la observación sin consulta formal. Oficina Técnica deberá completar el borrador
                  y revisar sus respaldos antes de firmar.
                </p>
              )}
              {(r?.content.question || (!r && prefill(issue))) && (
                <p className="notice">{r?.content.question || finding?.question}</p>
              )}
              <PrecedenceNotice
                sources={r?.content.sources ?? (prefill(issue) && finding ? finding.sources : [])}
              />
              {canReviewInOffice(w.members, r?.author || w.user) ? (
                <p>
                  El borrador y la investigación quedarán en Mis tareas de Oficina Técnica. Podrán completar y
                  firmar la solicitud antes de tu aprobación final.
                </p>
              ) : (
                <p role="alert">
                  Asigna un integrante activo de Oficina Técnica en Mi cuenta → Equipo antes de derivar la
                  RDI.
                </p>
              )}
              <div className="actions sticky">
                <button className="secondary" type="button" onClick={() => popup()}>
                  Cancelar
                </button>
                <button
                  className="primary"
                  type="button"
                  disabled={busy || !canReviewInOffice(w.members, r?.author || w.user)}
                  onClick={forward}
                >
                  Confirmar derivación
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
                    {w.user.name}, ¿quieres firmar esta versión como {roles[role].toLowerCase()}?
                    {role === 'field' && ' Pasará a Oficina Técnica.'}
                    {role === 'office' && ' Pasará a Administración de obra.'}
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
              {(dialog === 'sign' || dialog === 'issue') && <PrecedenceNotice sources={documentSources(r)} />}
              {dialog === 'issue' && (
                <>
                  <p>
                    Emisor · <strong>{w.user.name}</strong> · {roles.admin}
                  </p>
                  <p>Completa los dos campos obligatorios para emitir.</p>
                  <div className="stack">
                    <label className="field">
                      Prioridad
                      <select
                        required
                        value={priority}
                        onChange={(e) => setPriority(e.target.value)}
                        disabled={busy}
                      >
                        <option value="">Selecciona la prioridad</option>
                        {priorities.map((p) => (
                          <option key={p}>{p}</option>
                        ))}
                      </select>
                      {r.content.form?.priority && (
                        <small>Propuesta del borrador · {r.content.form.priority}</small>
                      )}
                    </label>
                    <label className="field">
                      Fecha requerida de respuesta
                      <input
                        type="date"
                        required
                        max="9999-12-31"
                        value={requiredDate}
                        onChange={(e) => setRequiredDate(e.target.validity.valid ? e.target.value : '')}
                        disabled={busy}
                      />
                      {r.content.form?.required && (
                        <small>Propuesta del borrador · {dateOnly(r.content.form.required)}</small>
                      )}
                    </label>
                  </div>
                  <p>
                    Se asignará un folio y el PDF quedará inmutable en el registro de esta obra.{' '}
                    {w.issueEmail ? (
                      <>
                        Recibirás el PDF final adjunto en <strong>{w.user.email}</strong>.
                      </>
                    ) : (
                      'El envío por correo está desactivado.'
                    )}
                  </p>
                </>
              )}
              {dialog === 'close' && <p>Se conservará el historial interno sin asignar un folio.</p>}
              {dialog === 'return' && (
                <p>
                  El documento volverá a {returnToOffice ? 'Oficina Técnica' : r.author.name}. Después de la
                  corrección se reiniciarán las aprobaciones.
                </p>
              )}
              {dialog === 'justify' && (
                <p>
                  Confirma que revisaste{' '}
                  {r.alerts.map((a) => a.current.code + ' rev. ' + displayRevision(a.current.rev)).join(', ')}{' '}
                  y explica por qué mantienes la referencia anterior.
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
                  {dialog === 'sign' ? 'Revisar borrador' : 'Cancelar'}
                </button>
                <button
                  className="primary"
                  disabled={
                    busy ||
                    (dialog === 'issue' && (!priority || !requiredDate)) ||
                    (!reason.trim() && !['sign', 'issue'].includes(dialog))
                  }
                  onClick={() => confirm(dialog as Approval)}
                >
                  {dialog === 'return' && returnToOffice
                    ? 'Devolver a Oficina Técnica'
                    : labels[dialog as Approval]}
                </button>
              </div>
            </>
          )}
        </Modal>
      )}
      {removal && (
        <ConfirmRemoval
          record={removal}
          docs={w.docs}
          busy={busy}
          close={() => askRemoval()}
          confirm={() =>
            perform(async () => {
              await call('deleteClosed', {
                id: removal.issueId,
                draft: removal.rdiId ? { id: removal.rdiId, version: removal.version } : null,
              })
              setRemoval(undefined)
              groupIds((ids) => ids.filter((id) => id !== removal.issueId))
              if (view === 'editor') go('list')
              notify('Registro eliminado. Los documentos se conservaron.')
            })
          }
        >
          {errorBox}
        </ConfirmRemoval>
      )}
    </div>
  )
}
