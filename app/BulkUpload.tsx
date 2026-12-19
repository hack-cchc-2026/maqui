'use client'

import { MAX_DOCUMENT_PAGES } from '../lib/document-limits'
import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, CloudUpload, X } from 'lucide-react'
import { classifyPdf, disciplines, documentTypes, revisionCells } from '../lib/catalog'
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
const fields = ['code', 'rev', 'title', 'type', 'discipline'] as const
const labels = {
  code: 'Código',
  rev: 'Revisión',
  title: 'Título',
  type: 'Tipo de documento',
  discipline: 'Especialidad',
}
type Row = {
  file: File
  data?: ReturnType<typeof classifyPdf>
  error?: string
  saved?: boolean
  automaticRev?: boolean
  mismatch?: string
}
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
    let ocr = false
    for (let i = 1; i <= Math.min(2, pdf.numPages); i++) {
      const page = await pdf.getPage(i)
      const content = await page.getTextContent().catch(() => null)
      if (content) revisions.push(...revisionCells(content.items))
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
    const suggestion = classifyPdf(
      file.name,
      pages.join('\n'),
      typeof info?.Title === 'string' ? info.Title : undefined,
      revisions,
    )
    if (ocr) suggestion.reason += ' · Se usó OCR local en la primera página.'
    const mismatch =
      previous && suggestion.code && normalize(previous.code) !== normalize(suggestion.code)
        ? suggestion.code
        : undefined
    if (previous) {
      suggestion.code = previous.code
      suggestion.title = previous.title
      suggestion.discipline = previous.discipline
      suggestion.type = previous.type
    }
    const automaticRev = !suggestion.rev && !suggestion.revisionConflict
    if (automaticRev) suggestion.rev = 'SR'
    return { file, data: suggestion, automaticRev, mismatch }
  } finally {
    await task.destroy()
  }
}

function review(rows: Row[], docs: Doc[]) {
  const current = new Map(docs.filter((d) => d.current).map((d) => [normalize(d.code), d.rev]))
  const key = (d: Pick<Doc, 'code' | 'rev'>) => JSON.stringify([normalize(d.code), normalize(d.rev)])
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
    current.set(code, normalize(data.rev))
    return {
      notice:
        prior && 'Nueva revisión. Reemplazará a la rev. ' + prior + ' como vigente y conservará la anterior.',
    }
  })
}

export function BulkUpload({ previous, docs, upload, done, busyChanged }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const [rows, setRows] = useState<Row[]>([])
  const [selectionError, setSelectionError] = useState('')
  const [drag, setDrag] = useState(false)
  const [reading, setReading] = useState('')
  const [saving, setSaving] = useState('')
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
      setRows((old) => [...old, row])
    }
    setReading('')
  }

  function apply() {
    setRows(
      rows.map((row) => {
        if (row.saved || !row.data) return row
        const data = { ...row.data }
        if (batch.type.trim()) data.type = batch.type.trim()
        if (batch.discipline.trim()) data.discipline = batch.discipline.trim()
        if (batch.rev.trim() && (row.automaticRev || !data.rev.trim()) && !data.revisionConflict) {
          data.rev = batch.rev.trim()
          return { ...row, data, automaticRev: false }
        }
        return { ...row, data }
      }),
    )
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
        setRows((old) => old.map((r) => (r === row ? { ...r, saved: !error, error } : r)))
      }
    } finally {
      setSaving('')
      busyChanged(false)
    }
    if (!blocked.size) done()
  }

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
          {previous.code} · Revisión vigente {previous.rev}
        </strong>
      )}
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
      <small>
        La clasificación se sugiere en este equipo. Revisa los datos antes de guardar. Los archivos solo se
        envían al confirmar y la carga no inicia el análisis con IA.
      </small>
      <datalist id="bulk-type">
        {documentTypes.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      <datalist id="bulk-discipline">
        {disciplines.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      {pending.filter((r) => r.data).length > 1 && (
        <fieldset disabled={busy} className={styles.batch}>
          <strong>Editar en conjunto</strong>
          {(['type', 'discipline', 'rev'] as const).map((f) => (
            <label className="field" key={f}>
              {f === 'rev' ? 'Revisiones sin identificar' : labels[f]}
              <input
                placeholder="Sin cambios"
                maxLength={160}
                list={f === 'rev' ? undefined : 'bulk-' + f}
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
        <div className={styles.list}>
          {rows.map(({ file, data, saved, error, mismatch, automaticRev }, i) => (
            <fieldset key={i} disabled={busy} className={styles.row}>
              <div className="bar">
                <strong className="grow">{file.name}</strong>
                {saved ? (
                  <span className={styles.ok}>
                    <CheckCircle2 /> Guardado
                  </span>
                ) : (
                  <button
                    type="button"
                    className="icon"
                    aria-label={'Quitar ' + file.name}
                    onClick={() => setRows(rows.filter((_, j) => j !== i))}
                  >
                    <X />
                  </button>
                )}
              </div>
              {data && !saved && (
                <>
                  <small>
                    {data.reason}{' '}
                    {automaticRev && '· SR significa sin revisión identificada. Puedes cambiarla.'}
                  </small>
                  {mismatch && (
                    <label className={styles.notice}>
                      <input
                        type="checkbox"
                        onChange={() =>
                          setRows(rows.map((r, j) => (i === j ? { ...r, mismatch: undefined } : r)))
                        }
                      />{' '}
                      El PDF indica {mismatch}. Confirmo que pertenece a {data.code}.
                    </label>
                  )}
                  <div className={styles.fields}>
                    {fields.map((f) => (
                      <label key={f} className="field">
                        {labels[f]}
                        <input
                          maxLength={160}
                          required
                          name={f}
                          readOnly={!!previous && f === 'code'}
                          value={data[f]}
                          list={f === 'type' || f === 'discipline' ? 'bulk-' + f : undefined}
                          aria-invalid={!data[f].trim() || data[f].length > 160}
                          onChange={(e) =>
                            setRows(
                              rows.map((r, j) =>
                                i === j
                                  ? {
                                      ...r,
                                      automaticRev: f === 'rev' ? false : r.automaticRev,
                                      data: { ...data, [f]: e.target.value },
                                    }
                                  : r,
                              ),
                            )
                          }
                        />
                      </label>
                    ))}
                  </div>
                </>
              )}
              {checks[i].notice && <small className={styles.notice}>{checks[i].notice}</small>}
              {(checks[i].issue || error) && (
                <small className={styles.error}>{checks[i].issue || error}</small>
              )}
            </fieldset>
          ))}
        </div>
      )}
      <div className="bar wrap">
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
                      : 'Se guardarán en el orden de la lista. La última revisión de cada código quedará vigente.'}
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
