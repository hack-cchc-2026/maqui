import { useId, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { disciplines, documentTypes } from '../lib/catalog'
import { seriesState } from '../lib/document-edit'
import { displayRevision } from '../lib/revision'
import { MAX_DOCUMENT_PAGES } from '../lib/document-limits'
import type { Doc, ClosedRecord } from '../lib/types'
import { when, Modal } from './common'
import css from './Documents.module.css'

export function ClosedRows({
  records,
  remove,
}: {
  records: ClosedRecord[]
  remove: (record: ClosedRecord) => void
}) {
  return records.map((record) => (
    <div className="listrow" key={record.issueId}>
      <span className="grow">
        <b>{record.subject}</b>
        <small>
          {record.author} · {record.rdiId ? 'Cierre' : 'Creación'} {when(record.date)}
        </small>
      </span>
      <button type="button" className="link danger-link" onClick={() => remove(record)}>
        <Trash2 aria-hidden /> Eliminar registro
      </button>
    </div>
  ))
}

export function ConfirmRemoval({
  record,
  docs,
  busy,
  close,
  confirm,
  children,
}: {
  record: ClosedRecord
  docs: Doc[]
  busy: boolean
  close: () => void
  confirm: () => void
  children: React.ReactNode
}) {
  const refs = docs.filter((d) => record.revisions.includes(d.id))
  return (
    <Modal
      title={record.rdiId ? 'Eliminar RDI cerrada' : 'Eliminar investigación cerrada'}
      close={() => {
        if (!busy) close()
      }}
    >
      {children}
      <fieldset className={css.edit} disabled={busy}>
        <div>
          <strong>{record.subject}</strong>
          <small>
            {record.author} · {record.rdiId ? 'Cierre' : 'Creación'} {when(record.date)}
          </small>
        </div>
        <p>
          {record.rdiId
            ? 'Se eliminarán la ficha, todas sus versiones, las firmas internas, el historial y la investigación de origen.'
            : 'Se eliminarán la observación, la investigación y sus resultados.'}{' '}
          Esta acción no se puede deshacer.
        </p>
        {refs.length > 0 && (
          <div>
            <strong>Documentos que se conservarán</strong>
            <p>{refs.map((d) => d.code + ' · Rev. ' + displayRevision(d.rev)).join(' / ')}</p>
            <small>
              Solo se retirarán las referencias de este registro. Si otra ficha o investigación usa un PDF,
              seguirá protegido.
            </small>
          </div>
        )}
        <div className={css.editActions}>
          <button type="button" autoFocus className="secondary" onClick={close}>
            Cancelar
          </button>
          <button type="button" className={'primary ' + css.delete} onClick={confirm}>
            <Trash2 aria-hidden />
            Eliminar registro definitivamente
          </button>
        </div>
      </fieldset>
    </Modal>
  )
}

export function DocumentEditor({
  doc,
  docs,
  records,
  removeRecord,
  busy,
  close,
  submit,
}: {
  doc: Doc
  docs: Doc[]
  records: ClosedRecord[]
  removeRecord: (record: ClosedRecord) => void
  busy: boolean
  close: () => void
  submit: (action: 'editDocument' | 'deleteDocument', body: FormData | Record<string, unknown>) => void
}) {
  const id = useId()
  const [previous] = useState(() => seriesState(docs, doc.code))
  const [removing, remove] = useState(false)
  const [replacement, setReplacement] = useState<File>()
  const other = docs.filter((d) => d.code === doc.code && d.id !== doc.id)
  const linked = records.filter((record) => record.revisions.includes(doc.id))
  const label = doc.code + ' · Rev. ' + displayRevision(doc.rev)
  return (
    <>
      <form
        hidden={removing}
        onSubmit={(event) => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          form.set('id', doc.id)
          form.set('previous', previous)
          if (replacement) submit('editDocument', form)
          else {
            form.delete('file')
            submit('editDocument', Object.fromEntries(form))
          }
        }}
      >
        <fieldset className={css.edit} disabled={busy}>
          <label className="field">
            Título
            <input name="title" required maxLength={160} defaultValue={doc.title} />
          </label>
          <div className={css.pair}>
            <label className="field">
              Código
              <input name="code" required maxLength={160} defaultValue={doc.code} />
            </label>
            <label className="field">
              Revisión
              <input name="rev" required maxLength={160} defaultValue={displayRevision(doc.rev)} />
            </label>
          </div>
          {other.length > 0 && (
            <small>
              Al cambiar el código se renombran las {other.length + 1} revisiones. Los demás cambios solo
              afectan a {label}.
            </small>
          )}
          <label className="field">
            Tipo de documento
            <input name="type" required maxLength={160} list={id + 'type'} defaultValue={doc.type} />
          </label>
          <datalist id={id + 'type'}>
            {documentTypes.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
          <label className="field">
            Especialidad
            <input
              name="discipline"
              required
              maxLength={160}
              list={id + 'area'}
              defaultValue={doc.discipline}
            />
          </label>
          <datalist id={id + 'area'}>
            {disciplines.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
          <label className="field">
            Reemplazar PDF (opcional)
            <input
              type="file"
              name="file"
              accept=".pdf,application/pdf"
              onChange={(e) => setReplacement(e.target.files?.[0])}
            />
          </label>
          {replacement ? (
            <label className={css.warning}>
              <input
                key={replacement.name + replacement.lastModified + replacement.size}
                type="checkbox"
                required
              />{' '}
              Confirmo que el archivo seleccionado sustituirá al PDF original de {label}.
            </label>
          ) : (
            <small>
              Hasta 16 MiB y {MAX_DOCUMENT_PAGES} páginas. Si quieres conservar el original, usa Nueva
              revisión.
            </small>
          )}
          <div className={css.editActions}>
            <button type="button" className={'link ' + css.warning} onClick={() => remove(true)}>
              <Trash2 />
              Eliminar
            </button>
            <button type="button" className="secondary" onClick={close}>
              Cancelar
            </button>
            <button className="primary">Guardar cambios</button>
          </div>
        </fieldset>
      </form>
      {removing && (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            const promote = new FormData(event.currentTarget).get('promote')
            submit('deleteDocument', { id: doc.id, previous, ...(promote ? { promote } : {}) })
          }}
        >
          <fieldset className={css.edit} disabled={busy}>
            {linked.length > 0 ? (
              <>
                <strong>{label} tiene registros cerrados vinculados</strong>
                <span>Revisa cada registro antes de eliminarlo. El PDF se elimina en otro paso.</span>
                <ClosedRows records={linked} remove={removeRecord} />
                <button type="button" className="secondary" onClick={() => remove(false)}>
                  Volver
                </button>
              </>
            ) : (
              <>
                <strong>¿Eliminar {label}?</strong>
                <span>{doc.title}</span>
                <span>
                  Se eliminarán esta revisión y su PDF de la obra. Esta acción no se puede deshacer.
                </span>
                {doc.current && other.length > 0 && (
                  <label className="field">
                    Revisión que quedará vigente
                    <select name="promote" required defaultValue="">
                      <option value="">Selecciona una revisión</option>
                      {other.map((d) => (
                        <option key={d.id} value={d.id}>
                          {displayRevision(d.rev)} · {d.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className={css.editActions}>
                  <button type="button" className="secondary" onClick={() => remove(false)}>
                    Volver
                  </button>
                  <button className={'primary ' + css.delete}>
                    <Trash2 />
                    Eliminar definitivamente
                  </button>
                </div>
              </>
            )}
          </fieldset>
        </form>
      )}
    </>
  )
}
