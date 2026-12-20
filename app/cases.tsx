import { documentSources, precedenceNote } from '@/lib/precedence'
import { displayRevision } from '../lib/revision'
import { RequestForm, Attachments, FollowPanel, FollowInfo } from './RdiForm'
import { describeForm, issuedForm } from '@/lib/rdi-form'
import formCss from './RdiForm.module.css'
import { useState, useRef, useEffect, type ReactNode } from 'react'
import { PagePreview } from './Documents'
import { ClosedRows } from './DocumentEditor'
import result from './Results.module.css'
import ResearchProgress from './ResearchProgress'
import { evidenceGroups } from '@/lib/evidence'
import { legend } from '@/lib/annotations'
import {
  ArrowRight,
  ScanSearch,
  Maximize2,
  BookOpen,
  ChevronRight,
  CheckCircle2,
  CircleAlert,
  ExternalLink,
  FileText,
  GitCompareArrows,
  History,
  PencilLine,
  RefreshCw,
  ScrollText,
  SearchCheck,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import type { Content, Finding, Issue, Rdi, Source, Workspace, ClosedRecord } from '@/lib/types'
import { canCloseRdi, canReturnRdi, needsReferral, officePrepares } from '@/lib/types'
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
  fileUrl,
} from './common'

export function PrecedenceNotice({ sources, show }: { sources: Source[]; show?: (items: Item[]) => void }) {
  const note = precedenceNote(sources)
  if (!note) return null
  return (
    <aside className={'notice warning ' + result.precedence} aria-label="Prelación documental">
      <strong>
        <CircleAlert aria-hidden="true" /> Revisar prelación documental
      </strong>
      <div>{note.guidance}</div>
      <details>
        <summary>{note.references}</summary>
        {sources
          .filter((s) => s.precedence)
          .map((s) => {
            const label = s.code + ' · Rev. ' + displayRevision(s.rev) + ' · pág. ' + s.page
            return (
              <div className={result.clause} key={s.docId + '-' + s.page}>
                {show ? (
                  <button
                    type="button"
                    className="link"
                    onClick={() => show([sourceItem(s)])}
                    aria-label={'Abrir ' + label}
                  >
                    {label} <ExternalLink aria-hidden="true" />
                  </button>
                ) : (
                  <b>{label}</b>
                )}
                <div>{s.criterion}</div>
                <blockquote>{s.note}</blockquote>
              </div>
            )
          })}
      </details>
    </aside>
  )
}

export function Sources({ sources, show }: { sources: Source[]; show: (items: Item[]) => void }) {
  const { used, discarded, ignored } = evidenceGroups(sources)
  const hasValues = used.some((s) => s.value)
  function row(s: Source, index: number) {
    return (
      <button className={'source ' + s.kind} key={s.docId + index} onClick={() => show([sourceItem(s)])}>
        <b>
          {s.code} · Rev. {displayRevision(s.rev)} · pág. {s.page} <ExternalLink />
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
          <div className={result.evidence}>
            <div className={result.caption}>
              <h3>
                <ShieldCheck aria-hidden />
                Evidencia utilizada
              </h3>
              {used.length >= 2 && (
                <button className="link" onClick={() => show(used.slice(0, 2).map(sourceItem))}>
                  <GitCompareArrows />
                  Comparar láminas
                </button>
              )}
            </div>
            {used.map((s, i) => {
              if (!s.manualRect && (!s.attached || !s.rect)) return null
              const item = sourceItem(s)
              const caption = s.code + ' · Rev. ' + displayRevision(s.rev) + ' · pág. ' + s.page
              return (
                <button
                  type="button"
                  key={i}
                  className={result.detail}
                  aria-label={[
                    'Ampliar recorte de ' + caption,
                    ...(item.annotations ?? []).map(
                      (m, j) => j + 1 + ' · ' + legend[m.kind].name + ' · ' + m.label,
                    ),
                  ].join('. ')}
                  onClick={() => show([{ ...item, focusDetail: true }])}
                >
                  <span className={result.detailBar}>
                    <span>
                      <ScanSearch aria-hidden />
                      {s.manualRect ? 'Recorte manual' : 'Recorte del plano'}
                    </span>
                    <span>
                      Ampliar <Maximize2 aria-hidden />
                    </span>
                  </span>
                  <PagePreview
                    className={result.detailImage}
                    url={item.url}
                    pageNumber={s.page}
                    label={'Detalle de ' + caption}
                    rect={item.rect}
                    marks={item.marks}
                    annotations={item.annotations}
                  />
                  {item.annotations?.map((m, j) => (
                    <span key={j} className={result.annotation}>
                      <b style={{ color: legend[m.kind].color }}>
                        {j + 1} · {legend[m.kind].name}
                      </b>{' '}
                      {m.label}
                    </span>
                  ))}
                  <span className={result.detailFooter}>
                    <b>{s.code}</b> · Rev. {displayRevision(s.rev)} · pág. {s.page}
                  </span>
                </button>
              )
            })}
            <table aria-label="Evidencia utilizada">
              <thead>
                <tr>
                  <th scope="col">Documento</th>
                  {hasValues && <th scope="col">Lectura</th>}
                  <th scope="col">Detalle</th>
                </tr>
              </thead>
              <tbody>
                {used.map((s, i) => {
                  const item = sourceItem(s)
                  return (
                    <tr key={s.docId + ':' + s.page + ':' + i}>
                      <th scope="row">
                        <button className={'source used ' + result.open} onClick={() => show([item])}>
                          {!s.attached && !s.manualRect && (
                            <PagePreview
                              className={result.thumb}
                              url={item.url}
                              pageNumber={item.page}
                              label={'Vista previa de ' + s.code}
                            />
                          )}
                          <span>
                            <b>
                              {s.code} <ExternalLink aria-hidden />
                            </b>
                            <small>
                              Rev. {displayRevision(s.rev)} · pág. {s.page}
                            </small>
                          </span>
                        </button>
                      </th>
                      {hasValues && (
                        <td className={result.value}>
                          {s.value?.includes(' × ')
                            ? s.value.split(/ · (?=V-?\d+ · )/i).map((part, n) => (
                                <span className={result.measure} key={n}>
                                  {part.replace(/(\d) (m|mm|cm)\b/g, '$1\u00a0$2')}
                                </span>
                              ))
                            : s.value || '—'}
                        </td>
                      )}
                      <td className={result.note}>
                        {s.note}
                        {s.criterion && <small>{s.criterion}</small>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {!!discarded.length && (
        <>
          <h3 className={result.excluded}>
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
const seconds = (ms: number) =>
  ms > 0 && ms < 10
    ? '< 0,01 s'
    : ms / 1000 < 1
      ? (ms / 1000).toFixed(2).replace('.', ',') + ' s'
      : (ms / 1000).toFixed(1).replace('.', ',') + ' s'

function TokenCount({ usage }: { usage: NonNullable<Finding['usage']> }) {
  const n = usage.calls.length
  const calls = n === 1 ? '1 llamada' : n + ' llamadas'
  const format = (tokens: number) => tokens.toLocaleString('es-CL')
  if (n && !usage.calls.some((c) => c.total !== undefined))
    return <p>El proveedor no informó el consumo de tokens · {calls}</p>
  return (
    <p>
      <b>
        {format(usage.total)} tokens{usage.complete ? '' : ' (parcial)'}
      </b>{' '}
      · {calls}
      {usage.complete && n > 0 && (
        <>
          {' '}
          · {format(usage.input)} de entrada y {format(usage.output)} de salida
        </>
      )}
    </p>
  )
}

function StageTimes({ timing }: { timing: NonNullable<Finding['timing']> }) {
  return (
    <div className="stage-times">
      <dl>
        <div>
          <dt>Tiempo total en el servidor</dt>
          <dd>{seconds(timing.totalMs)}</dd>
        </div>
        {timing.stages.map(({ name, count, durationMs }) => (
          <div key={name}>
            <dt>
              {name} <span>× {count}</span>
            </dt>
            <dd>{seconds(durationMs)}</dd>
          </div>
        ))}
      </dl>
      <p>El contador indica cuántas veces se ejecutó cada etapa. Algunas etapas se superponen.</p>
    </div>
  )
}

// Mobile evidence and draft tabs should use the same framing for the same reading.
function displayedSources(sources: Source[], draft?: Source[]) {
  if (!draft) return sources
  return sources.map((s) =>
    s.kind !== 'used'
      ? s
      : (draft.find(
          (d) =>
            d.docId === s.docId &&
            d.page === s.page &&
            d.note === s.note &&
            d.value === s.value &&
            d.criterion === s.criterion &&
            d.precedence === s.precedence &&
            JSON.stringify(d.rect) === JSON.stringify(s.rect),
        ) ?? s),
  )
}
function RetryVerification({ until, retry }: { until: number; retry: () => void }) {
  const [expired, setExpired] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), Math.max(0, until - Date.now()))
    return () => clearTimeout(timer)
  }, [until])
  if (expired)
    return <p>La verificación guardada venció. Vuelve a investigar para revisar las fuentes vigentes.</p>
  return (
    <div className="stack">
      <button className="primary" type="button" onClick={retry}>
        <RefreshCw aria-hidden />
        Reintentar verificación
      </button>
      <small>Se repetirá solo la segunda lectura con los mismos documentos y recortes.</small>
    </div>
  )
}
export function Findings({
  issue,
  activity,
  show,
  research,
  retryVerification,
  context,
  busy,
  error,
  limit,
  match,
  draftSources,
  createActions,
  readOnly = false,
}: {
  issue: Issue
  activity: string[]
  show: (items: Item[]) => void
  research: () => void
  retryVerification: (attemptId: string) => void
  context: () => void
  busy: boolean
  limit?: string
  error?: string
  match: (id: string) => void
  draftSources?: Source[]
  createActions?: ReactNode
  readOnly?: boolean
}) {
  const canRetry = limit !== 'catalog' && limit !== 'history'
  const reference = error?.match(/ Referencia (LUNA-[A-F0-9]{10})\.$/)
  const f = issue.finding
  const displayed = f && displayedSources(f.sources, draftSources)
  const OutcomeIcon =
    f &&
    {
      clear: CheckCircle2,
      missing: CircleAlert,
      review: CircleAlert,
      new: GitCompareArrows,
      similar: History,
    }[f.outcome]
  return (
    <section className="box findings">
      {busy ? (
        <ResearchProgress key={issue.id} activity={activity} />
      ) : (
        <div className="heading">
          <h2>
            <SearchCheck />
            {f ? 'Resultado de la investigación' : 'Investigación'}
          </h2>
          {!readOnly && !error && (
            <button
              className="icon"
              aria-label="Volver a investigar"
              title="Volver a investigar"
              onClick={research}
            >
              <RefreshCw />
            </button>
          )}
        </div>
      )}
      {error && !readOnly && (
        <div className={result.interrupted} role="alert">
          <div className="grow">
            <b className="result-label">
              <CircleAlert aria-hidden="true" /> Investigación incompleta
            </b>
            <p>{reference ? error.slice(0, reference.index) : error}</p>
            {reference && (
              <p>
                Referencia <code>{reference[1]}</code>
              </p>
            )}
            <small>Tu observación se conserva. Este intento no generó una propuesta nueva.</small>
            {activity.length > 0 && (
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
      {f && (busy || error) && (
        <p className="notice">
          Se muestra el último análisis guardado. Revisa la vigencia antes de continuar.
        </p>
      )}
      {f && (
        <>
          <div className={'highlight ' + f.outcome + ' ' + result.verdict}>
            <b className="result-label" role="status">
              {OutcomeIcon && <OutcomeIcon aria-hidden="true" />}
              {outcomes[f.outcome]}
            </b>
            {f.subject && <h3>{f.subject}</h3>}
            <p>{f.summary}</p>
            {f.verified && (
              <small>
                <ShieldCheck aria-hidden />
                Segunda lectura concordante · Revisa los originales antes de continuar.
              </small>
            )}
            {f.outcome === 'missing' && (
              <>
                <h3>Para continuar la revisión</h3>
                <p>{f.pending || f.question}</p>
                {!readOnly && (
                  <button className="secondary" disabled={busy} onClick={context}>
                    <PencilLine />
                    Aportar contexto
                  </button>
                )}
              </>
            )}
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
          {f.outcome === 'new' && f.question && (
            <div className={result.question}>
              <h3>Consulta sugerida</h3>
              <p>{f.question}</p>
            </div>
          )}
          {f.outcome !== 'missing' && f.pending && (
            <p className={result.pending}>
              <b>{f.outcome === 'review' ? 'Motivo de la revisión' : 'Información pendiente'}</b> ·{' '}
              {f.pending}
            </p>
          )}
          {!busy && !readOnly && !error && f.outcome === 'review' && f.retryUntil && f.attemptId && (
            <RetryVerification
              key={f.attemptId}
              until={f.retryUntil}
              retry={() => retryVerification(f.attemptId!)}
            />
          )}
          <PrecedenceNotice sources={f.sources} show={show} />
          {createActions}
          <Sources show={show} sources={displayed ?? f.sources} />
          {(f.actions.length > 0 || f.timing) && (
            <details>
              <summary>Actividad de la investigación</summary>
              {f.usage && <TokenCount usage={f.usage} />}
              {f.timing && <StageTimes timing={f.timing} />}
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
      {!f && createActions}
      {!readOnly && !busy && (
        <div className="actions">
          {f?.outcome !== 'missing' && (
            <button className="link" disabled={busy} onClick={context}>
              <PencilLine />
              Aportar contexto
            </button>
          )}
          {canRetry && (
            <button className="link" disabled={busy} onClick={research}>
              <RefreshCw />
              {error && !f?.retryUntil ? 'Reintentar' : f ? 'Volver a investigar' : 'Investigar antecedentes'}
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
  context,
  dismiss,
  open,
  children,
}: {
  issues: Issue[]
  active: Issue
  w: Workspace
  select: (id: string) => void
  context: (i: Issue) => void
  dismiss: (i: Issue) => void
  open: (r: Rdi) => void
  children: ReactNode
}) {
  return (
    <div className={active.finding ? 'columns ' + result.layout : 'columns'}>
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
              {i.finding && issues.length > 1 && (
                <span className={'pill ' + i.finding.outcome}>{outcomes[i.finding.outcome]}</span>
              )}
              <p>{i.text}</p>
              {done ? (
                <span className="muted">
                  <CheckCircle2 /> Cerrada sin emisión
                </span>
              ) : (
                <div className="actions">
                  {r && (
                    <button className="primary" onClick={() => open(r)}>
                      {statuses[r.state]} <ArrowRight />
                    </button>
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
  investigating,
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
  investigating: boolean
}) {
  const used = w.issues.find((i) => i.id === r.issueId)?.finding?.sources.filter((s) => s.kind === 'used')
  const repeated =
    data.sources.some((s) => s.attached || s.manualRect) &&
    used?.length === data.sources.length &&
    displayedSources(used, data.sources).every((s, i) => s === data.sources[i])
  const me = task(r, w.user)
  const complete = r.state === 'issued' || r.state === 'closed'
  const admin = w.user.role === 'admin'
  const canChange = me && (admin || officePrepares(r) || ['draft', 'returned'].includes(r.state))
  const fieldSignature = me && r.state === 'office' && r.signatures.find((s) => s.by.role === 'field')
  const forward = needsReferral(r) || (admin && r.author.role === 'admin' && dirty)
  const toOffice = admin && r.author.role === 'admin'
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
      name: k,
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
          v{r.version} · {r.author.name} · Formato{' '}
          {w.issues.find((i) => i.id === r.issueId)?.template?.name ?? 'RDI Facil'}
        </span>
        <span className="grow" />
        {r.state === 'closed' && admin && w.closedRecords?.some((c) => c.rdiId === r.id) && (
          <button className="link danger-link" onClick={() => act('deleteClosed')}>
            <Trash2 aria-hidden />
            Eliminar registro
          </button>
        )}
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
      {(r.state === 'returned' ||
        (officePrepares(r) && returned?.by.role === 'admin' && returned.version === r.version)) && (
        <div className="notice warning">
          <b>Devuelta a {officePrepares(r) ? 'Oficina Técnica' : r.author.name}</b> {returned?.reason}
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
                {cited.code} · citada {displayRevision(cited.rev)} · vigente {displayRevision(current.rev)}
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
            {key === 'evidence' && investigating && (
              <span className="research-dot" aria-label="Investigando" role="img" />
            )}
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
              {dirty ? 'Cambios sin guardar' : 'Versión guardada'} ·{' '}
              {fieldSignature
                ? `Al guardar cambios se crea otra versión. La firma de Terreno se conserva en la v${fieldSignature.version}.`
                : 'Los datos declarados requieren revisión.'}
            </small>
          )}
          <div className={formCss.sub}>A · Solicitud de información</div>
          {input('subject')}
          {input('disciplines')}
          <RequestForm
            r={r}
            site={w.site.name}
            form={r.state === 'issued' ? issuedForm(r) : data.form}
            admin={w.members.find((m) => m.role === 'admin')}
            editable={editable}
            change={(form) => change({ ...data, form })}
          />
          <div className={formCss.sub}>A.4 · Descripción y consulta</div>
          <small className="muted">
            Describe los hechos y las fuentes en tercera persona. La observación original se conserva en la
            investigación.
          </small>
          {input('background', 4)}
          {data.sources.length ? (
            <>
              <PrecedenceNotice
                sources={documentSources({ content: data, additionalPrecedence: r.additionalPrecedence })}
                show={show}
              />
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
          {data.pending && <small className="muted">Pendiente de revisión interna · {data.pending}</small>}
          <Attachments form={data.form} editable={editable} change={(form) => change({ ...data, form })} />
          <div className={formCss.sub}>A.7 y A.8 · Firmas y toma de conocimiento</div>
          <p className="muted">
            {r.signatures.length
              ? r.signatures.map((s) => s.by.name + ' · v' + s.version).join(' / ')
              : 'Las aprobaciones se registran en el circuito de firmas.'}
          </p>
          <FollowPanel r={r} user={w.user} open={() => act('follow')} />
          {!complete && (
            <div className="bottom">
              {me ? (
                <>
                  {forward && (
                    <p className="muted">
                      Oficina Técnica debe revisar y firmar esta versión antes de la aprobación final.
                    </p>
                  )}
                  <div className="actions">
                    {editable && (
                      <button className="secondary" disabled={!dirty || !enabled} onClick={save}>
                        Guardar cambios
                      </button>
                    )}
                    {!forward && canReturnRdi(r.state) ? (
                      <button className="secondary" onClick={() => act('return')}>
                        {toOffice ? 'Devolver a Oficina Técnica' : 'Devolver al autor'}
                      </button>
                    ) : null}
                    <button
                      className="primary"
                      disabled={!enabled || (forward ? investigating : r.alerts.length > 0)}
                      onClick={() => act(forward ? 'forward' : sign || dirty ? 'sign' : 'issue')}
                    >
                      {forward ? (
                        <>
                          Derivar a Oficina Técnica <ArrowRight aria-hidden="true" />
                        </>
                      ) : sign || dirty ? (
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
                  {canCloseRdi(r.state) && (
                    <button className="subtle" onClick={() => act('close')}>
                      {r.signatures.length ? 'Cerrar sin emitir' : 'Descartar borrador'}
                    </button>
                  )}
                </>
              ) : (
                <p className="notice">Próxima acción a cargo de {nextRole(r)}.</p>
              )}
            </div>
          )}
        </section>
        <div className="stack">
          <div className={'editor-research' + (repeated ? ' ' + result.repeated : '')}>{children}</div>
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
          {e.follow && <FollowInfo data={e.follow} />}
        </div>
      ))}
    </>
  )
}
export function Diff({
  before,
  after,
  onlyChanges = false,
}: {
  before?: Content
  after: Content
  onlyChanges?: boolean
}) {
  return (
    <div>
      {(['subject', 'disciplines', 'background', 'question', 'form', 'sources'] as (keyof Content)[]).map(
        (k) => {
          const render = (c: Content) =>
            k === 'sources'
              ? c.sources
                  .map(
                    (s) =>
                      s.code +
                      ' rev. ' +
                      displayRevision(s.rev) +
                      ' · pág. ' +
                      s.page +
                      ' ' +
                      (s.value || s.note) +
                      (s.manualRect
                        ? ' · Recorte manual ' +
                          s.manualRect.map((n) => Number((n * 100).toFixed(2)) + '%').join(' / ')
                        : ''),
                  )
                  .join('\n')
              : k === 'form'
                ? describeForm(c.form)
                : c[k]
          const changed = before && JSON.stringify(before[k]) !== JSON.stringify(after[k])
          return !onlyChanges || changed ? (
            <div className="entry" key={k}>
              <b>{k === 'sources' ? 'Fuentes' : k === 'form' ? 'Datos de emisión' : fields[k]}</b>
              {changed && <del>{render(before) || 'Sin información'}</del>}
              <span className={changed ? 'newText' : ''}>{render(after) || 'Sin información'}</span>
            </div>
          ) : null
        },
      )}
    </div>
  )
}
export function List({
  w,
  tasks,
  open,
  resume,
  remove,
}: {
  w: Workspace
  tasks: boolean
  open: (r: Rdi) => void
  resume: (i: Issue) => void
  remove: (record: ClosedRecord) => void
}) {
  const [q, set] = useState('')
  const [state, setState] = useState('')
  const standalone =
    !tasks && state === 'closed'
      ? (w.closedRecords?.filter((c) => !c.rdiId && clean(c.subject + ' ' + c.author).includes(clean(q))) ??
        [])
      : []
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
              {r.content.disciplines || 'Especialidad por confirmar'} · {when(r.updatedAt)}
            </small>
            {nextRole(r) && (
              <small>
                {r.alerts.length ? 'Revisar antecedentes · ' : ''}
                {r.state === 'approved' ? 'Exporta' : needsReferral(r) ? 'Deriva' : 'Firma'} {nextRole(r)}
              </small>
            )}
          </span>
          <Pill state={r.state} />
          <ChevronRight />
        </button>
      ))}
      {standalone.length > 0 && (
        <section>
          <h3>Investigaciones cerradas sin RDI</h3>
          <ClosedRows records={standalone} remove={remove} />
        </section>
      )}
      {!list.length && !standalone.length && (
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
