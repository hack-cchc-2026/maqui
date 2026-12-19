'use client'

import { MAX_DOCUMENT_PAGES } from '../lib/document-limits'
import { useId, useEffect, useRef, useState } from 'react'
import { CheckCircle2, ChevronDown, ChevronRight, CloudUpload, ListFilter, X } from 'lucide-react'
import { disciplines, documentTypes, planCode, titleBlockCells, suggestPdf } from '../lib/catalog'
import { displayRevision } from '../lib/revision'
import type { Doc } from '../lib/types'
import { scanPage } from './scan'
import styles from './BulkUpload.module.css'

type Props = {
  previous?: Doc
  docs: Doc[]
  upload: (form: FormData) => Promise<void>
  done: () => void
  busyChanged: (busy: boolean) => void
}
const fields = ['title', 'code', 'rev', 'type', 'discipline'] as const
const labels = {
  code: 'Código',
  rev: 'Revisión',
  title: 'Título',
  type: 'Tipo de documento',
  discipline: 'Especialidad',
}
type Row = {
  file: File
  data?: ReturnType<typeof suggestPdf>['data']
  error?: string
  saved?: boolean
  manualCode?: boolean
  automaticRev?: boolean
  mismatch?: string
}
type UploadRow = Row & { key: number; expanded?: boolean }
const normalize = (value: string) => value.trim().toUpperCase()

async function inspect(file: File, previous?: Doc): Promise<Row> {
  if (file.size > 16 * 1024 * 1024) return { file, error: 'Supera el máximo de 16 MiB.' }
  const data = new Uint8Array(await file.arrayBuffer())
  if (String.fromCharCode(...data.subarray(0, 5)) !== '%PDF-')
    return { file, error: 'El archivo debe ser un PDF.' }
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'
  const task = pdfjs.getDocument({
    data,
    cMapUrl: '/pdfjs/cmaps/',
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    wasmUrl: '/pdfjs/wasm/',
    iccUrl: '/pdfjs/iccs/',
    maxImageSize: 25000000,
  })
  try {
    const pdf = await task.promise
    if (pdf.numPages > MAX_DOCUMENT_PAGES)
      return { file, error: `Supera el máximo de ${MAX_DOCUMENT_PAGES} páginas.` }
    const info = await pdf
      .getMetadata()
      .then((m) => m.info as { Title?: unknown })
      .catch(() => undefined)
    const pages: string[] = []
    const revisions: string[] = []
    const codes: string[] = []
    let ocr = false
    for (let i = 1; i <= Math.min(2, pdf.numPages); i++) {
      const page = await pdf.getPage(i)
      const content = await page.getTextContent().catch(() => null)
      if (content) {
        const cells = titleBlockCells(content.items)
        revisions.push(...cells.revisions)
        codes.push(...cells.codes)
      }
      let text =
        content?.items.map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '')).join('') ??
        ''
      if (i === 1 && text.trim().length < 20) {
        const scanned = await scanPage(page).catch(() => '')
        if (scanned.trim()) {
          text += '\n' + scanned
          ocr = true
        }
      }
      pages.push(text)
    }
    const { data: suggestion, automaticRev } = suggestPdf(
      file.name,
      pages.join('\n'),
      typeof info?.Title === 'string' ? info.Title : undefined,
      revisions,
      codes,
    )
    if (ocr) suggestion.reason += ' · Se usó OCR local en la primera página.'
    const mismatch =
      previous && suggestion.codeConflict
        ? 'varios códigos'
        : previous &&
            suggestion.code &&
            normalize(previous.code) !== normalize(suggestion.code) &&
            normalize(previous.code) !== normalize(suggestion.sheetCode)
          ? suggestion.code
          : undefined
    if (previous) {
      suggestion.sheetCode = ''
      suggestion.code = previous.code
      suggestion.title = previous.title
      suggestion.discipline = previous.discipline
      suggestion.type = previous.type
    }
    return { file, data: suggestion, automaticRev, mismatch }
  } finally {
    await task.destroy()
  }
}

function review(rows: Row[], docs: Doc[]) {
  const current = new Map(
    docs.filter((d) => d.current).map((d) => [normalize(d.code), displayRevision(d.rev)]),
  )
  const key = (d: Pick<Doc, 'code' | 'rev'>) =>
    JSON.stringify([normalize(d.code), normalize(displayRevision(d.rev))])
  const known = new Set(docs.map(key))
  const seen = new Set<string>()
  return rows.map(({ data, saved, error, mismatch, automaticRev }) => {
    if (saved) return {}
    if (!data) return { issue: error }
    if (mismatch) return { issue: 'Confirma el código del archivo o quítalo de la carga.' }
    const missing = fields.filter((f) => !data[f].trim())
    if (missing.length)
      return { issue: 'Completa ' + missing.map((f) => labels[f].toLowerCase()).join(', ') + '.' }
    if (fields.some((f) => data[f].trim().length > 160))
      return { issue: 'Usa hasta 160 caracteres por campo.' }
    if (known.has(key(data))) return { issue: 'Este código y revisión ya existen en la obra.' }
    if (seen.has(key(data))) return { issue: 'Código y revisión repetidos en esta carga.' }
    seen.add(key(data))
    const code = normalize(data.code)
    const prior = current.get(code)
    if (prior && automaticRev)
      return {
        issue: 'El código ya tiene una revisión vigente. Indica la nueva revisión antes de reemplazarla.',
      }
    current.set(code, normalize(displayRevision(data.rev)))
    return {
      notice:
        prior && 'Nueva revisión. Reemplazará a la rev. ' + prior + ' como vigente y conservará la anterior.',
    }
  })
}

export function BulkUpload({ previous, docs, upload, done, busyChanged }: Props) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const nextKey = useRef(0)
  const [rows, setRows] = useState<UploadRow[]>([])
  const [selectionError, setSelectionError] = useState('')
  const [drag, setDrag] = useState(false)
  const [reading, setReading] = useState('')
  const [saving, setSaving] = useState('')
  const [batchOpen, setBatchOpen] = useState(false)
  const batchButton = useRef<HTMLButtonElement>(null)
  const [batch, setBatch] = useState({ type: '', discipline: '', rev: '' })
  const busy = !!(saving || reading)
  const pending = rows.filter((r) => !r.saved)
  const checks = review(rows, docs)
  const issues = checks.filter((c) => c.issue).length
  const saved = rows.length - pending.length
  const failed = pending.filter((r) => r.data && r.error).length

  async function add(files: File[]) {
    if (busy) return
    if (previous && files.length !== 1) return setSelectionError('Selecciona un solo PDF para esta revisión.')
    setSelectionError('')
    for (const [i, file] of files.entries()) {
      if (!mounted.current) return
      setReading('Leyendo ' + (i + 1) + ' de ' + files.length + ' · ' + file.name)
      const row = await inspect(file, previous).catch(() => ({
        file,
        error: 'No se pudo leer. Revisa que sea un PDF válido y sin contraseña.',
      }))
      const key = nextKey.current++
      setRows((old) => [...old, { ...row, key }])
    }
    setReading('')
  }

  function update(row: UploadRow, changes: Partial<UploadRow>) {
    setRows((old) => old.map((r) => (r.key === row.key ? { ...r, ...changes } : r)))
  }

  function apply() {
    setRows(
      rows.map((row) => {
        if (row.saved || !row.data) return row
        const data = { ...row.data }
        if (batch.type.trim()) data.type = batch.type.trim()
        if (batch.discipline.trim()) data.discipline = batch.discipline.trim()
        if (!row.manualCode && data.sheetCode && data.type === 'Plano')
          data.code = planCode(data.discipline, data.sheetCode)
        if (batch.rev.trim() && (row.automaticRev || !data.rev.trim()) && !data.revisionConflict) {
          data.rev = batch.rev.trim()
          return { ...row, data, automaticRev: false }
        }
        return { ...row, data }
      }),
    )
    batchButton.current?.focus()
    setBatchOpen(false)
    setBatch({ type: '', discipline: '', rev: '' })
  }

  async function save() {
    if (busy || issues || !pending.length) return
    busyChanged(true)
    // Mantener el orden de vigencia incluso si falla una revisión intermedia.
    const blocked = new Set<string>()
    try {
      for (const [i, row] of pending.entries()) {
        const data = row.data!
        const code = normalize(data.code)
        setSaving('Guardando ' + (i + 1) + ' de ' + pending.length + ' · ' + row.file.name)
        let error: string | undefined
        if (blocked.has(code)) error = 'Pendiente por un error en una revisión anterior del mismo código.'
        else {
          const form = new FormData()
          form.set('file', row.file)
          for (const f of fields) form.set(f, data[f].trim())
          try {
            await upload(form)
          } catch (e) {
            blocked.add(code)
            error = (e instanceof Error && e.message) || 'No se pudo guardar el documento.'
          }
        }
        setRows((old) => old.map((r) => (r.key === row.key ? { ...r, saved: !error, error } : r)))
      }
    } finally {
      setSaving('')
      busyChanged(false)
    }
    if (!blocked.size) done()
  }

  const canBatch = pending.filter((r) => r.data).length > 1
  return (
    <div className={styles.root}>
      <input
        hidden
        ref={input}
        type="file"
        multiple={!previous}
        accept="application/pdf,.pdf"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          void add(files)
        }}
      />
      {previous && (
        <strong>
          {previous.code} · Revisión vigente {displayRevision(previous.rev)}
        </strong>
      )}
      <div className={styles.scroll} role="region" aria-label="Archivos de la carga" tabIndex={0}>
        {(!previous || !rows.length) && (
          <button
            type="button"
            className={styles.drop}
            data-active={drag}
            disabled={busy}
            onClick={() => input.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              setDrag(!busy)
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDrag(false)
              void add(Array.from(e.dataTransfer.files))
            }}
          >
            <CloudUpload /> Selecciona o arrastra {previous ? 'un PDF' : 'uno o varios PDF'}
            <small>Hasta 16 MiB y {MAX_DOCUMENT_PAGES} páginas por archivo</small>
          </button>
        )}
        {selectionError && (
          <small role="alert" className={styles.error}>
            {selectionError}
          </small>
        )}

        <datalist id={id + 'type'}>
          {documentTypes.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
        <datalist id={id + 'discipline'}>
          {disciplines.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
        <div className={styles.tools}>
          <small>
            Revisa los datos sugeridos en este equipo. Los PDF solo se envían al guardar, sin iniciar análisis
            con IA.
          </small>
          {canBatch && (
            <button
              type="button"
              className="link"
              ref={batchButton}
              aria-expanded={batchOpen}
              aria-controls={id + 'batch'}
              onClick={() => setBatchOpen(!batchOpen)}
            >
              <ListFilter aria-hidden="true" /> Editar en conjunto <ChevronDown aria-hidden="true" />
            </button>
          )}
        </div>
        {canBatch && (
          <fieldset
            hidden={!batchOpen}
            id={id + 'batch'}
            disabled={busy}
            className={styles.batch}
            aria-label="Editar en conjunto"
          >
            {(['type', 'discipline', 'rev'] as const).map((f) => (
              <label className="field" key={f} htmlFor={id + 'batch' + f}>
                {f === 'rev' ? 'Revisiones sin identificar' : labels[f]}
                <input
                  id={id + 'batch' + f}
                  placeholder="Sin cambios"
                  maxLength={160}
                  list={f === 'rev' ? undefined : id + f}
                  value={batch[f]}
                  onChange={(e) => setBatch({ ...batch, [f]: e.target.value })}
                />
              </label>
            ))}
            <button
              type="button"
              className="secondary"
              disabled={!Object.values(batch).some((v) => v.trim())}
              onClick={apply}
            >
              Aplicar a pendientes
            </button>
          </fieldset>
        )}
        {rows.length > 0 && (
          <table className={styles.list} aria-label="Documentos seleccionados">
            <thead>
              <tr>
                {fields.map((f) => (
                  <th key={f} scope="col">
                    {labels[f]}
                  </th>
                ))}
                <th scope="col" aria-label="Acciones" />
              </tr>
            </thead>
            {rows.map((row, i) => {
              const { file, data, saved, mismatch, automaticRev } = row
              const editable = data && !saved
              const prefix = id + row.key + '-'
              const error = checks[i].issue || row.error
              const conflict = data?.codeConflict || data?.revisionConflict
              const expanded = row.expanded ?? rows.length === 1
              return (
                <tbody key={row.key} data-expanded={expanded}>
                  <tr className={styles.row}>
                    {!editable && (
                      <th scope="row" colSpan={5} className={styles.filename}>
                        {data?.title || file.name}
                      </th>
                    )}
                    {editable &&
                      fields.map((f) => {
                        const Cell = f === 'title' ? 'th' : 'td'
                        return (
                          <Cell key={f} scope={f === 'title' ? 'row' : undefined}>
                            <div className={styles.cell}>
                              {f === 'title' && (
                                <button
                                  className={styles.detailsButton}
                                  type="button"
                                  aria-label={'Detalles de ' + (data.title || file.name)}
                                  aria-expanded={expanded}
                                  aria-controls={prefix + 'details'}
                                  onClick={() => update(row, { expanded: !expanded })}
                                >
                                  <ChevronRight aria-hidden="true" />
                                </button>
                              )}
                              <label htmlFor={prefix + f}>{labels[f]}</label>
                              <input
                                maxLength={160}
                                required
                                disabled={busy}
                                id={prefix + f}
                                name={f}
                                aria-describedby={[
                                  f !== 'title' && prefix + 'title',
                                  error && prefix + 'error',
                                  f === 'rev' && automaticRev && prefix + 'auto',
                                ]
                                  .filter(Boolean)
                                  .join(' ')}
                                readOnly={!!previous && f === 'code'}
                                value={data[f]}
                                title={data[f]}
                                list={f === 'type' || f === 'discipline' ? id + f : undefined}
                                aria-invalid={!data[f].trim() || data[f].length > 160}
                                onChange={(e) => {
                                  const next = { ...data, [f]: e.target.value }
                                  if (
                                    (f === 'discipline' || f === 'type') &&
                                    next.type === 'Plano' &&
                                    next.sheetCode &&
                                    !row.manualCode
                                  )
                                    next.code = planCode(next.discipline, next.sheetCode)
                                  update(row, {
                                    manualCode: row.manualCode || f === 'code',
                                    automaticRev: f === 'rev' ? false : automaticRev,
                                    data: next,
                                  })
                                }}
                              />
                            </div>
                          </Cell>
                        )
                      })}
                    <td className={styles.action}>
                      {saved ? (
                        <span className={styles.ok} role="img" aria-label="Guardado" title="Guardado">
                          <CheckCircle2 aria-hidden="true" />
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="icon"
                          aria-label={'Quitar ' + file.name}
                          disabled={busy}
                          onClick={() => setRows(rows.filter((r) => r.key !== row.key))}
                        >
                          <X aria-hidden="true" />
                        </button>
                      )}
                    </td>
                  </tr>
                  {editable && (
                    <tr id={prefix + 'details'} hidden={!expanded && !conflict}>
                      <td colSpan={6} className={styles.details}>
                        <small>
                          {data.reason}
                          {automaticRev && (
                            <span id={prefix + 'auto'}> · Sin revisión identificada. Se sugiere 0.</span>
                          )}
                        </small>
                      </td>
                    </tr>
                  )}
                  {(mismatch || checks[i].notice || error) && (
                    <tr>
                      <td colSpan={6} className={styles.messages}>
                        {mismatch && data && (
                          <label className={styles.notice}>
                            <input
                              type="checkbox"
                              disabled={busy}
                              onChange={() => update(row, { mismatch: undefined })}
                            />{' '}
                            El PDF indica {mismatch}. Confirmo que pertenece a {data.code}.
                          </label>
                        )}
                        {checks[i].notice && <small className={styles.notice}>{checks[i].notice}</small>}
                        {error && (
                          <small id={prefix + 'error'} className={styles.error}>
                            {error}
                          </small>
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              )
            })}
          </table>
        )}
      </div>
      <div className={styles.footer}>
        <div className="grow" role="status">
          {reading ||
            saving ||
            (rows.length > 0 && (
              <>
                <strong>
                  {rows.length === 1
                    ? issues
                      ? 'Revisa los datos'
                      : '1 documento listo'
                    : saved + ' de ' + rows.length + ' guardados'}
                </strong>
                {issues > 0 ? (
                  <small className={styles.error}>
                    Corrige o quita los archivos con problemas ({issues}).
                  </small>
                ) : failed > 0 ? (
                  <small className={styles.error}>Quedaron pendientes por error ({failed}).</small>
                ) : (
                  <small>
                    {rows.length === 1
                      ? 'Al guardar, esta revisión quedará vigente.'
                      : 'La última revisión de cada código en la lista quedará vigente.'}
                  </small>
                )}
              </>
            ))}
        </div>
        {rows.length > 0 && (
          <button
            type="button"
            className="primary"
            disabled={busy || issues > 0}
            onClick={pending.length ? save : done}
          >
            {previous && pending.length
              ? 'Guardar revisión'
              : pending.length
                ? (failed ? 'Reintentar pendientes' : 'Guardar') + ' (' + pending.length + ')'
                : 'Listo'}
          </button>
        )}
      </div>
    </div>
  )
}
