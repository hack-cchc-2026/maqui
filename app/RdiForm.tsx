import { useState } from 'react'
import { FileDown, Plus, Trash2 } from 'lucide-react'
import {
  canFollow,
  followEvent,
  issuer,
  followLabels,
  impacts,
  outcomes,
  priorities,
  requestLabels,
  type RequestFields,
  type FollowFields,
  dateOnly,
} from '@/lib/rdi-form'
import { roles, type Member, type Rdi } from '@/lib/types'
import { fileUrl, when } from './common'
import css from './RdiForm.module.css'

export function RequestForm({
  form = {},
  change,
  editable,
  r,
  site,
  admin,
}: {
  form?: RequestFields
  change: (data: RequestFields) => void
  editable: boolean
  r: Rdi
  site: string
  admin?: Member
}) {
  const sender = issuer(r) ?? (r.state !== 'issued' ? admin : undefined)
  function field(key: Exclude<keyof RequestFields, 'priority' | 'impacts'>, type = 'text') {
    const attrs = {
      name: key,
      value: form[key] ?? '',
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        change({ ...form, [key]: e.target.value }),
    }
    return (
      <label className="field">
        {requestLabels[key]}
        {type === 'notes' ? (
          <textarea rows={2} maxLength={1500} {...attrs} />
        ) : (
          <input
            {...attrs}
            type={type}
            min={type === 'number' ? 0 : undefined}
            max={type === 'number' ? 9999 : undefined}
            maxLength={160}
            placeholder="Sin indicar"
          />
        )}
      </label>
    )
  }
  return (
    <details className={css.panel}>
      <summary>Datos de emisión</summary>
      <fieldset disabled={!editable}>
        <legend>A.1 · Identificación</legend>
        <div className={css.grid}>
          {field('company')}
          {field('projectId')}
        </div>
        <small>Confirma el ID del proyecto en las bases técnicas. Si no consta, déjalo vacío.</small>
        {field('references', 'notes')}
      </fieldset>
      <fieldset disabled={!editable}>
        <legend>A.2 · Emisor y destinatario</legend>
        <p>
          {site} · {sender?.name ?? 'Por confirmar'} · {roles.admin}
        </p>
        {field('recipient')}
      </fieldset>
      <fieldset disabled={!editable}>
        <legend>A.3 · Prioridad y plazo</legend>
        {!r.folio && <small>Datos propuestos. Administración debe completar ambos campos al emitir.</small>}
        <div className={css.grid}>
          <label className="field">
            Prioridad
            <select
              value={form.priority ?? ''}
              onChange={(e) => change({ ...form, priority: e.target.value as RequestFields['priority'] })}
            >
              <option value="">Sin definir</option>
              {priorities.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          {field('required', 'date')}
        </div>
      </fieldset>
    </details>
  )
}
export function Attachments({
  form = {},
  editable,
  change,
}: {
  form?: RequestFields
  editable: boolean
  change: (v: RequestFields) => void
}) {
  return (
    <details className={css.panel}>
      <summary>A.5 y A.6 · Adjuntos e incidencia</summary>
      <fieldset disabled={!editable}>
        <legend>Adjuntos externos</legend>
        <p>
          Los recortes verificados se incluyen automáticamente. Registra aquí los anexos que se entregan por
          separado.
        </p>
        <label className="field">
          Antecedentes adjuntos
          <textarea
            maxLength={1500}
            rows={2}
            value={form.attachments ?? ''}
            onChange={(e) => change({ ...form, attachments: e.target.value })}
          />
        </label>
        <label className="field">
          Páginas adjuntas externas
          <input
            type="number"
            min={0}
            max={9999}
            value={form.pages ?? ''}
            onChange={(e) => change({ ...form, pages: e.target.value })}
          />
        </label>
      </fieldset>
      <fieldset disabled={!editable}>
        <legend>Incidencia declarada</legend>
        <div className={css.checks}>
          {impacts.map((i) => (
            <label key={i}>
              <input
                type="checkbox"
                checked={form.impacts?.includes(i) ?? false}
                onChange={(e) =>
                  change({
                    ...form,
                    impacts: e.target.checked
                      ? [...(form.impacts ?? []), i]
                      : (form.impacts ?? []).filter((x) => x !== i),
                  })
                }
              />
              {i}
            </label>
          ))}
        </div>
        <label className="field">
          Detalle de incidencia
          <textarea
            rows={2}
            maxLength={1500}
            value={form.impactNote ?? ''}
            onChange={(e) => change({ ...form, impactNote: e.target.value })}
          />
        </label>
      </fieldset>
    </details>
  )
}
export function FollowInfo({ data }: { data: FollowFields }) {
  return (
    <div className={css.info}>
      {(Object.keys(followLabels) as (keyof FollowFields)[]).map((k) => {
        const v = data[k]
        const value = Array.isArray(v)
          ? v.map((d) => [d.name, dateOnly(d.date), d.signature].filter(Boolean).join(' · ')).join('\n')
          : typeof v === 'boolean'
            ? v
              ? 'Sí'
              : ''
            : k === 'date' || k === 'reviewDate'
              ? dateOnly(v)
              : v
        return value ? (
          <p key={k}>
            <b>{followLabels[k]}</b>
            <br />
            {value}
          </p>
        ) : null
      })}
    </div>
  )
}
export function FollowPanel({ r, user, open }: { r: Rdi; user: Member; open: () => void }) {
  const event = followEvent(r)
  return (
    <div className={css.panel}>
      <b>B · Respuesta y C · Evaluación y distribución</b>
      {event?.follow ? (
        <>
          <p>
            Registro de {event.by.name} · {when(event.at)}
          </p>
          <FollowInfo data={event.follow} />
        </>
      ) : (
        <p>
          {r.state === 'issued'
            ? 'Respuesta pendiente. Conserva el PDF emitido y registra por separado la contestación recibida.'
            : 'Se completan después de emitir la solicitud.'}
        </p>
      )}
      {r.state === 'issued' && (
        <div className="actions">
          {canFollow(user.role) && (
            <button className="secondary" onClick={open}>
              {event ? 'Actualizar seguimiento' : 'Registrar respuesta'}
            </button>
          )}
          {event && (
            <a className="secondary" href={fileUrl('follow', r.id)} download={r.folio + '-seguimiento.pdf'}>
              <FileDown />
              PDF de seguimiento
            </a>
          )}
        </div>
      )}
    </div>
  )
}

export function FollowForm({
  r,
  busy,
  submit,
}: {
  r: Rdi
  busy: boolean
  submit: (follow: FollowFields, events: number) => void
}) {
  const [count] = useState(r.events.length)
  const [data, set] = useState<FollowFields>(
    () => followEvent(r)?.follow ?? { answer: '', responder: '', date: '' },
  )
  const rows = data.distribution ?? []
  const stale = count !== r.events.length
  function field(
    k:
      | 'answer'
      | 'responder'
      | 'date'
      | 'position'
      | 'signature'
      | 'attachments'
      | 'pages'
      | 'reviewer'
      | 'reviewDate'
      | 'review',
    type = 'text',
  ) {
    const props = {
      required: ['answer', 'responder', 'date'].includes(k),
      value: data[k] ?? '',
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        set({ ...data, [k]: e.target.value }),
    }
    return (
      <label className="field">
        {followLabels[k]}
        {props.required ? ' *' : ''}
        {type === 'notes' ? (
          <textarea {...props} rows={k === 'answer' ? 4 : 2} maxLength={k === 'answer' ? 5000 : 1500} />
        ) : (
          <input
            type={type}
            maxLength={160}
            min={k === 'reviewDate' ? data.date : k === 'pages' ? 0 : undefined}
            max={k === 'pages' ? 9999 : undefined}
            {...props}
          />
        )}
      </label>
    )
  }
  return (
    <form
      className={css.form}
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy && !stale) submit(data, count)
      }}
    >
      <p>
        Transcribe la respuesta recibida. Los campos con * son obligatorios. Las referencias de firma
        identifican constancias externas, sin firmar por terceros.
      </p>
      <fieldset disabled={busy}>
        <legend>B · Respuesta</legend>
        {field('answer', 'notes')}
        <div className={css.grid}>
          {field('responder')}
          {field('position')}
          {field('date', 'date')}
          {field('signature')}
        </div>
        {field('attachments', 'notes')}
        {field('pages', 'number')}
      </fieldset>
      <fieldset disabled={busy}>
        <legend>C.1 · Evaluación</legend>
        <label className="field">
          Evaluación
          <select
            value={data.outcome ?? ''}
            onChange={(e) => set({ ...data, outcome: e.target.value as FollowFields['outcome'] })}
          >
            <option value="">Pendiente</option>
            {outcomes.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <div className={css.grid}>
          {field('reviewer')}
          {field('reviewDate', 'date')}
        </div>
        <div className={css.checks}>
          {(['newRdi', 'modifies'] as const).map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={!!data[k]}
                onChange={(e) => set({ ...data, [k]: e.target.checked })}
              />
              {followLabels[k]}
            </label>
          ))}
        </div>
        {field('review', 'notes')}
      </fieldset>
      <fieldset disabled={busy}>
        <legend>C.2 · Distribución</legend>
        <p>Registra entregas realizadas. Esta acción no envía correos.</p>
        {rows.map((row, i) => (
          <div key={i} className={css.recipient}>
            {(['name', 'date', 'signature'] as const).map((k, j) => (
              <label className="field" key={k}>
                {['Destinatario *', 'Fecha de entrega', 'Constancia de firma'][j]}
                <input
                  required={k === 'name'}
                  type={k === 'date' ? 'date' : 'text'}
                  maxLength={160}
                  value={row[k]}
                  onChange={(e) =>
                    set({
                      ...data,
                      distribution: rows.map((d, n) => (n === i ? { ...d, [k]: e.target.value } : d)),
                    })
                  }
                />
              </label>
            ))}
            <button
              type="button"
              className="icon"
              aria-label={'Quitar destinatario ' + (i + 1)}
              onClick={() => set({ ...data, distribution: rows.filter((_, n) => n !== i) })}
            >
              <Trash2 />
            </button>
          </div>
        ))}
        <button
          type="button"
          disabled={rows.length >= 24}
          className="link"
          onClick={() => set({ ...data, distribution: [...rows, { name: '', date: '', signature: '' }] })}
        >
          <Plus />
          Agregar destinatario
        </button>
      </fieldset>
      {stale && (
        <p role="alert">Hay un registro más reciente. Cierra y vuelve a abrir para revisar los cambios.</p>
      )}
      <div className="actions sticky">
        <button className="primary" disabled={busy || stale}>
          Guardar seguimiento
        </button>
      </div>
    </form>
  )
}
