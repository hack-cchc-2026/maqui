import { useState, useRef, type ReactNode } from 'react'
import { evidenceGroups } from '@/lib/evidence'
import {
  ArrowRight,
  BookOpen,
  ChevronRight,
  CheckCircle2,
  CircleAlert,
  ExternalLink,
  FilePlus2,
  FolderOpen,
  Upload,
  Files,
  FileText,
  GitCompareArrows,
  History,
  LoaderCircle,
  PencilLine,
  RefreshCw,
  ScrollText,
  SearchCheck,
  ShieldCheck,
} from 'lucide-react'
import { canUploadDocuments } from '@/lib/types'
import type { Content, Finding, Issue, Rdi, Source, Doc, Workspace } from '@/lib/types'
import {
  type Item,
  fields,
  type Key,
  docItem,
  sourceItem,
  when,
  outcomes,
  statuses,
  Pill,
  Track,
  SearchBox,
  nextRole,
  task,
  clean,
  DocIcon,
  fileUrl,
} from './common'

export function Sources({ sources, show }: { sources: Source[]; show: (items: Item[]) => void }) {
  const { used, discarded, ignored } = evidenceGroups(sources)
  function row(s: Source, index: number) {
    return (
      <button className={'source ' + s.kind} key={s.docId + index} onClick={() => show([sourceItem(s)])}>
        <b>
          {s.code} · Rev. {s.rev} · pág. {s.page} <ExternalLink />
        </b>
        {s.value && <strong>{s.value}</strong>}
        <span>{s.note}</span>
        {s.criterion && <small>{s.criterion}</small>}
        {s.kind === 'discarded' && <span className="link">Abrir documento</span>}
      </button>
    )
  }
  return (
    <>
      {!!used.length && (
        <>
          <h3>
            <ShieldCheck />
            Evidencia utilizada
          </h3>
          <div className="sourcegrid">{used.map(row)}</div>
          {used.length >= 2 && (
            <button className="secondary full" onClick={() => show(used.slice(0, 2).map(sourceItem))}>
              <GitCompareArrows />
              Comparar láminas
            </button>
          )}
        </>
      )}
      {!!discarded.length && (
        <>
          <h3>
            <CircleAlert />
            Descartado para esta conclusión
          </h3>
          {discarded.map(row)}
        </>
      )}
      {!!ignored.length && (
        <details open>
          <summary>Sin aporte de evidencia ({ignored.length})</summary>
          {ignored.map(row)}
        </details>
      )}
    </>
  )
}
export function Findings({
  issue,
  activity,
  show,
  research,
  context,
  busy,
  error,
  limit,
  match,
  actions,
  readOnly = false,
}: {
  issue: Issue
  activity: string[]
  show: (items: Item[]) => void
  research: () => void
  context: () => void
  busy: boolean
  limit?: string
  error?: string
  match: (id: string) => void
  actions?: ReactNode
  readOnly?: boolean
}) {
  const canRetry = limit !== 'catalog' && limit !== 'history'
  const f = issue.finding
  return (
    <section className="box findings">
      <div className="heading">
        <h2>
          <SearchCheck />
          Investigación
        </h2>
        {!readOnly && !error && (
          <button
            className="icon"
            disabled={busy}
            aria-label="Volver a investigar"
            title="Volver a investigar"
            onClick={research}
          >
            <RefreshCw />
          </button>
        )}
      </div>
      {busy && (
        <p className="notice" role="status">
          <LoaderCircle className="spin" />
          Consultando antecedentes de la obra…
        </p>
      )}
      {busy && !!activity.length && (
        <ul className="activity" aria-live="polite">
          {activity.map((line, k) => (
            <li key={k}>{line}</li>
          ))}
        </ul>
      )}
      {error && !readOnly && (
        <div className="notice warning" role="alert">
          <div className="grow">
            {limit && <b>Investigación incompleta</b>}
            <p>{error}</p>
            {limit && <small>Tu observación se conserva. Este intento no generó una propuesta nueva.</small>}
            {limit && activity.length > 0 && (
              <details>
                <summary>Actividad antes de la interrupción</summary>
                <ul>
                  {activity.map((line, index) => (
                    <li key={index}>{line}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </div>
      )}
      {actions}
      {f && (busy || error) && (
        <p className="notice">
          Se muestra el último análisis guardado. Revisa la vigencia antes de continuar.
        </p>
      )}
      {f && (
        <>
          <div className={'highlight ' + f.outcome}>
            <b>{outcomes[f.outcome]}</b>
            <p>{f.summary}</p>
          </div>
          {f.match && (
            <button className="source" onClick={() => match(f.match!.id)}>
              <b>
                {f.match.folio}
                <ExternalLink />
              </b>
              <span>{f.match.description}</span>
            </button>
          )}
          <Sources show={show} sources={f.sources} />
          {f.pending && (
            <>
              <h3>Información pendiente</h3>
              <p>{f.pending}</p>
            </>
          )}
          {f.question && (
            <>
              <h3>Consulta sugerida</h3>
              <p>{f.question}</p>
            </>
          )}
          {!!f.actions.length && (
            <details>
              <summary>Actividad de la investigación</summary>
              <ul>
                {f.actions.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      {!f && !busy && !error && <p>La observación está registrada. Aún falta verificar los antecedentes.</p>}
      {!readOnly && (
        <div className="actions">
          <button className="link" disabled={busy} onClick={context}>
            <PencilLine />
            Aportar contexto
          </button>
          {canRetry && (
            <button className="link" disabled={busy} onClick={research}>
              <RefreshCw />
              {error ? 'Reintentar' : f ? 'Volver a investigar' : 'Investigar antecedentes'}
            </button>
          )}
        </div>
      )}
    </section>
  )
}
export function Interview({
  issues,
  active,
  w,
  select,
  create,
  context,
  dismiss,
  open,
  children,
}: {
  issues: Issue[]
  active: Issue
  w: Workspace
  select: (id: string) => void
  create: (id: string) => void
  context: (i: Issue) => void
  dismiss: (i: Issue) => void
  open: (r: Rdi) => void
  children: ReactNode
}) {
  return (
    <div className="columns">
      <div className="stack">
        {issues.map((i, n) => {
          const r = w.rdis.find((r) => r.issueId === i.id)
          const done = (!r && i.closed) || r?.state === 'closed'
          return (
            <section className={'box issue ' + (active.id === i.id ? 'selected' : '')} key={i.id}>
              <button className="casehead" onClick={() => select(i.id)}>
                <span className="number">{String(n + 1).padStart(2, '0')}</span>
                <span className="grow">
                  <b>{i.subject}</b>
                  <small>{i.location || 'Ubicación por confirmar'}</small>
                </span>
                <ChevronRight />
              </button>
              {i.finding && (
                <span className={'pill ' + i.finding.outcome}>{outcomes[i.finding.outcome]}</span>
              )}
              <p>{i.text}</p>
              {done ? (
                <span className="muted">
                  <CheckCircle2 /> Cerrada sin emisión
                </span>
              ) : (
                <div className="actions">
                  {r ? (
                    <button className="primary" onClick={() => open(r)}>
                      {statuses[r.state]} <ArrowRight />
                    </button>
                  ) : (
                    w.user.role !== 'admin' && (
                      <button className="primary" onClick={() => create(i.id)}>
                        <FilePlus2 />
                        {issues.length > 1
                          ? 'Crear RDI para este problema'
                          : i.finding && i.finding.outcome !== 'new'
                            ? 'Crear RDI igualmente'
                            : 'Crear RDI'}
                      </button>
                    )
                  )}
                  {!r && (
                    <button className="secondary" onClick={() => dismiss(i)}>
                      {i.finding?.outcome === 'clear'
                        ? 'Aceptar aclaración'
                        : i.finding?.outcome === 'similar'
                          ? 'Reconocer coincidencia'
                          : 'Cerrar sin emitir'}
                    </button>
                  )}
                  {!r && (
                    <button className="link" onClick={() => context(i)}>
                      Editar observación
                    </button>
                  )}
                </div>
              )}
            </section>
          )
        })}
      </div>
      <div id="evidence">{children}</div>
    </div>
  )
}

export function Editor({
  r,
  w,
  data,
  change,
  edit,
  editable,
  show,
  act,
  save,
  dirty,
  children,
  enabled,
}: {
  r: Rdi
  w: Workspace
  data: Content
  change: (v: Content) => void
  edit: () => void
  editable: boolean
  show: (items: Item[]) => void
  act: (action: string) => void
  save: () => void
  dirty: boolean
  children: ReactNode
  enabled: boolean
}) {
  const me = task(r, w.user)
  const complete = r.state === 'issued' || r.state === 'closed'
  const admin = w.user.role === 'admin'
  const canChange = me && (admin || ['draft', 'returned'].includes(r.state))
  const returned = r.events.findLast((e) => e.action === 'Devolución')
  const [tab, setTab] = useState<'edit' | 'evidence' | 'route'>('edit')
  const offsets = useRef<Partial<Record<typeof tab, number>>>({})
  function changeTab(next: typeof tab) {
    if (tab === next) return
    offsets.current[tab] = window.scrollY
    setTab(next)
    requestAnimationFrame(() => window.scrollTo(0, offsets.current[next] ?? 0))
  }
  function input(k: Key, lines = 0) {
    const shared = {
      value: data[k],
      maxLength: 5000,
      readOnly: !editable,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        change({ ...data, [k]: e.target.value }),
      placeholder: 'Por confirmar',
    }
    return (
      <label key={k} className="field">
        {fields[k]}
        {lines ? <textarea {...shared} rows={lines} /> : <input {...shared} />}
      </label>
    )
  }
  const sign = r.state !== 'approved'
  return (
    <>
      <div className="bar wrap">
        <Pill state={r.state} />
        <span className="muted">
          v{r.version} · {r.author.name}
        </span>
        <span className="grow" />
        <button className="link" onClick={() => act('history')}>
          <History />
          Versiones
        </button>
        <button className="secondary" onClick={() => act('preview')}>
          <FileText />
          {r.folio ? 'Ver PDF' : 'Vista previa'}
        </button>
        {r.folio && (
          <a className="primary" href={fileUrl('rdi', r.id)} download={r.folio + '.pdf'}>
            Descargar PDF
          </a>
        )}
      </div>
      {r.state === 'returned' && (
        <div className="notice warning">
          <b>Devuelta a {r.author.name}</b> {returned?.reason}
        </div>
      )}
      {r.alerts.length > 0 && !complete && (
        <section className="box warning">
          <h2>
            <CircleAlert />
            Cambió una revisión utilizada
          </h2>
          {r.alerts.map(({ cited, current }) => (
            <div className="bar wrap" key={cited.id}>
              <span>
                {cited.code} · citada {cited.rev} · vigente {current.rev}
              </span>
              <button className="link" onClick={() => show([docItem(cited), docItem(current)])}>
                Comparar revisiones
              </button>
            </div>
          ))}
          {me && (
            <div className="actions">
              <button className="secondary" onClick={() => act('research')}>
                Volver a investigar
              </button>
              <button className="link" onClick={() => act('justify')}>
                Justificar revisión anterior
              </button>
            </div>
          )}
        </section>
      )}
      <div className="mobileTabs">
        {(['edit', 'evidence', 'route'] as const).map((key, i) => (
          <button className={tab === key ? 'on' : ''} key={key} onClick={() => changeTab(key)}>
            {['Borrador', 'Evidencias', 'Firmas'][i]}
          </button>
        ))}
      </div>
      <div className={'columns editor tab-' + tab}>
        <section className="box document">
          <div className="heading">
            <h2>
              <ScrollText />
              Requerimiento de información
            </h2>
            {!editable && canChange && (
              <button className="secondary" onClick={edit}>
                <PencilLine />
                Editar
              </button>
            )}
          </div>
          {editable && (
            <small className="muted">
              {dirty ? 'Cambios sin guardar' : 'Versión guardada'} · Los datos declarados requieren revisión.
            </small>
          )}
          {input('subject')}
          <div className="half">
            {input('element')}
            {input('disciplines')}
          </div>
          {input('location')}
          {input('text', 3)}
          {input('background', 4)}
          {data.sources.length ? (
            <>
              <Sources sources={data.sources} show={show} />
              {editable && (
                <button className="link" onClick={() => change({ ...data, sources: [] })}>
                  Quitar respaldos del borrador
                </button>
              )}
            </>
          ) : (
            <p className="muted">Sin respaldos incorporados. La información sigue por verificar.</p>
          )}
          {input('question', 3)}
          {input('pending', 2)}
          {!complete && (
            <div className="bottom">
              {me ? (
                <>
                  <div className="actions">
                    {editable && (
                      <button className="secondary" disabled={!dirty || !enabled} onClick={save}>
                        Guardar cambios
                      </button>
                    )}
                    {r.state === 'admin' || r.state === 'office' || r.state === 'approved' ? (
                      <button className="secondary" onClick={() => act('return')}>
                        Devolver al autor
                      </button>
                    ) : null}
                    <button
                      className="primary"
                      disabled={!enabled || r.alerts.length > 0}
                      onClick={() => act(sign || dirty ? 'sign' : 'issue')}
                    >
                      {sign || dirty ? (
                        <>
                          <PencilLine />
                          Firmar RDI
                        </>
                      ) : (
                        <>
                          Exportar PDF
                          <ArrowRight />
                        </>
                      )}
                    </button>
                  </div>
                  <button className="subtle" onClick={() => act('close')}>
                    {r.signatures.length ? 'Cerrar sin emitir' : 'Descartar borrador'}
                  </button>
                </>
              ) : (
                <p className="notice">Próxima acción a cargo de {nextRole(r)}.</p>
              )}
            </div>
          )}
        </section>
        <div className="stack">
          <div className="editor-research">{children}</div>
          <div className="editor-route">
            <Track r={r} />
          </div>
        </div>
      </div>
    </>
  )
}

export function Versions({ r }: { r: Rdi }) {
  const [selected, set] = useState(r.versions.length - 1)
  const version = r.versions[selected]
  return (
    <>
      <label className="field">
        Versión a consultar
        <select value={selected} onChange={(e) => set(Number(e.target.value))}>
          {r.versions.map((_, i) => (
            <option value={i} key={i}>
              Versión {i + 1}
            </option>
          ))}
        </select>
      </label>
      {version && <Diff before={r.versions[selected - 1]} after={version} />}
      <h3>Historial de la RDI</h3>
      {[...r.events].reverse().map((e, i) => (
        <div className="entry" key={i}>
          <b>
            {e.action} · v{e.version}
          </b>
          <small>
            {e.by.name} {e.by.email && <span>({e.by.email})</span>} · {when(e.at)}
          </small>
          {e.reason && <p>{e.reason}</p>}
        </div>
      ))}
    </>
  )
}
export function proposal(issue: Issue, data: Content, f: Finding) {
  return {
    ...data,
    element: issue.element || data.element,
    disciplines: issue.disciplines || data.disciplines,
    location: issue.location || data.location,
    text: issue.text,
    question: f.question || data.question,
    pending: f.pending,
    background: f.summary,
    sources: f.sources.filter((s) => s.kind === 'used'),
  }
}
export function Diff({
  before,
  after,
  skip,
  onlyChanges = false,
}: {
  before?: Content
  after: Content
  skip?: (k: keyof Content) => void
  onlyChanges?: boolean
}) {
  return (
    <div>
      {([...Object.keys(fields), 'sources'] as (keyof Content)[]).map((k) => {
        const render = (c: Content) =>
          k === 'sources'
            ? c.sources
                .map((s) => s.code + ' rev. ' + s.rev + ' · pág. ' + s.page + ' ' + (s.value || s.note))
                .join('\n')
            : c[k]
        const changed = before && JSON.stringify(before[k]) !== JSON.stringify(after[k])
        return !onlyChanges || changed ? (
          <div className="entry" key={k}>
            <b>{k === 'sources' ? 'Fuentes' : fields[k]}</b>
            {changed && <del>{render(before) || 'Sin información'}</del>}
            <span className={changed ? 'newText' : ''}>{render(after) || 'Sin información'}</span>
            {skip && changed && (
              <button className="link" onClick={() => skip(k)}>
                Mantener mi versión
              </button>
            )}
          </div>
        ) : null
      })}
    </div>
  )
}
export function List({
  w,
  tasks,
  open,
  resume,
}: {
  w: Workspace
  tasks: boolean
  open: (r: Rdi) => void
  resume: (i: Issue) => void
}) {
  const [q, set] = useState('')
  const [state, setState] = useState('')
  const list = w.rdis.filter(
    (r) =>
      (!tasks || task(r, w.user)) &&
      (!state || r.state === state) &&
      clean([r.folio, ...Object.values(r.content)].join(' ')).includes(clean(q)),
  )
  const pending = w.issues.filter(
    (i) =>
      i.authorId === w.user.id &&
      !i.closed &&
      !w.rdis.some((r) => r.issueId === i.id) &&
      clean(i.subject + ' ' + i.text).includes(clean(q)),
  )
  return (
    <section className="box">
      <div className="bar wrap">
        <SearchBox value={q} set={set} placeholder="Buscar por folio, ubicación o texto" />
        {!tasks && (
          <select aria-label="Estado" value={state} onChange={(e) => setState(e.target.value)}>
            <option value="">Todos los estados</option>
            {Object.entries(statuses).map(([k, s]) => (
              <option value={k} key={k}>
                {s}
              </option>
            ))}
          </select>
        )}
      </div>
      {list.map((r) => (
        <button className="listrow" key={r.id} onClick={() => open(r)}>
          <span className="docicon">
            <FileText />
          </span>
          <span className="grow">
            <b>
              {r.folio ? r.folio + ' · ' : ''}
              {r.content.subject || 'Sin asunto'}
            </b>
            <small>
              {r.content.location || 'Ubicación pendiente'} · {when(r.updatedAt)}
            </small>
            {nextRole(r) && (
              <small>
                {r.alerts.length ? 'Revisar antecedentes · ' : ''}
                {r.state === 'approved' ? 'Exporta' : 'Firma'} {nextRole(r)}
              </small>
            )}
          </span>
          <Pill state={r.state} />
          <ChevronRight />
        </button>
      ))}
      {!list.length && (
        <p className="empty">
          {tasks
            ? 'No tienes RDI pendientes de revisión.'
            : !w.rdis.length
              ? 'Aún no hay RDI en esta obra.'
              : 'No hay RDI con estos filtros.'}
        </p>
      )}
      {tasks && pending.length > 0 && (
        <>
          <h3>Investigaciones abiertas</h3>
          {pending.map((i) => (
            <button key={i.id} className="listrow" onClick={() => resume(i)}>
              <BookOpen />
              <span className="grow">
                <b>{i.subject}</b>
                <small>{i.location}</small>
              </span>
              <ChevronRight />
            </button>
          ))}
        </>
      )}
    </section>
  )
}
export function Docs({
  w,
  open,
  upload,
  bulk,
}: {
  w: Workspace
  open: (items: Item[]) => void
  bulk: () => void
  upload: (d?: Doc) => void
}) {
  const [q, set] = useState('')
  const [history, setHistory] = useState(false)
  const [type, setType] = useState('')
  const canUpload = canUploadDocuments(w.user)
  const buttons = canUpload && (
    <div className="bar wrap doc-buttons">
      <button className="primary" onClick={() => upload()}>
        <Upload />
        Cargar documento
      </button>
      <button className="secondary" onClick={bulk}>
        <Files />
        Carga masiva
      </button>
    </div>
  )
  if (!w.docs.length) {
    return (
      <section className="box first-doc">
        <span>
          <FolderOpen />
        </span>
        <h2>{canUpload ? 'Carga el primer documento' : 'Aún no hay documentos'}</h2>
        <p>
          {canUpload
            ? 'Agrega un plano, una especificación u otro antecedente. Registra el código y la revisión que aparecen en el documento.'
            : 'Pide al administrador de la obra que habilite tu permiso para subir documentación.'}
        </p>
        {canUpload && (
          <>
            {buttons}
            <small>PDF sin contraseña · Hasta 16 MiB y 100 páginas</small>
          </>
        )}
      </section>
    )
  }
  const docs = w.docs.filter(
    (d) =>
      (!type || d.type === type) &&
      (history || d.current) &&
      clean(Object.values(d).join(' ')).includes(clean(q)),
  )
  return (
    <section className="box">
      <div className="bar wrap">
        <SearchBox value={q} set={set} placeholder="Buscar código, título o especialidad" />
        <label className="bar">
          <input type="checkbox" checked={history} onChange={(e) => setHistory(e.target.checked)} />
          Incluir anteriores
        </label>
        <select aria-label="Tipo de documento" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Todos los tipos</option>
          {Array.from(new Set(w.docs.map((d) => d.type)))
            .sort()
            .map((t) => (
              <option key={t}>{t}</option>
            ))}
        </select>
        {buttons}
      </div>
      {docs.map((d) => (
        <div className="listrow" key={d.id}>
          <button className="grow bar" onClick={() => open([docItem(d)])}>
            <DocIcon doc={d} />
            <span className="grow">
              <b>
                {d.code} · {d.title}
              </b>
              <small>
                {d.type} · {d.discipline} · Rev. {d.rev} · {d.pages} pág.
              </small>
            </span>
            <span className={'pill ' + (d.current ? 'issued' : '')}>
              {d.current ? 'Vigente' : 'Reemplazada'}
            </span>
            <ChevronRight />
          </button>
          {d.current && canUpload && (
            <button className="link" onClick={() => upload(d)}>
              Nueva revisión
            </button>
          )}
        </div>
      ))}
      {!docs.length && <p className="empty">No hay documentos para esta búsqueda.</p>}
    </section>
  )
}
