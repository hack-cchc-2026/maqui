import { useEffect, useRef, useState } from 'react'
import {
  Download,
  Folder,
  FolderOpen,
  Upload,
  LayoutGrid,
  List,
  GitCompareArrows,
  X,
  FileText,
  Files,
  ArrowUp,
  ArrowDown,
  ChevronRight,
  SlidersHorizontal,
  FileUp,
  RotateCcw,
} from 'lucide-react'
import { MAX_DOCUMENT_PAGES } from '../lib/document-limits'
import { canUploadDocuments, type Doc, type Workspace } from '../lib/types'
import { clean, docItem, SearchBox, type Item } from './common'
import css from './Documents.module.css'

const collator = new Intl.Collator('es-CL', { numeric: true, sensitivity: 'base' })
const unique = (values: string[]) => Array.from(new Set(values)).sort(collator.compare)

// Only fetch visible covers. Limit simultaneous PDF workers on mobile.
const lanes = [Promise.resolve(), Promise.resolve()]
let nextLane = 0
function Cover({ doc }: { doc: Doc }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const url = docItem(doc).url
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const controller = new AbortController()
    const { signal } = controller
    async function draw() {
      if (!canvas || signal.aborted) return
      const [pdfjs, response] = await Promise.all([
        import('pdfjs-dist'),
        fetch(url, { signal, cache: 'no-store' }),
      ])
      if (!response.ok) throw Error()
      const data = await response.arrayBuffer()
      if (signal.aborted) return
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
        const page = await (await task.promise).getPage(1)
        if (signal.aborted) return
        const size = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({ scale: Math.min(620 / size.width, 360 / size.height) })
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        const render = page.render({ canvas, viewport })
        signal.addEventListener('abort', () => render.cancel(), { once: true })
        await render.promise
      } finally {
        await task.destroy()
      }
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return
        observer.disconnect()
        const lane = nextLane++ % lanes.length
        lanes[lane] = lanes[lane].then(draw).catch(() => {
          if (!signal.aborted) setFailed(true)
        })
      },
      { rootMargin: '120px' },
    )
    observer.observe(canvas)
    return () => {
      observer.disconnect()
      controller.abort()
    }
  }, [url])
  return (
    <span className={css.cover}>
      {failed ? (
        <span>
          <FileText /> Abrir PDF
        </span>
      ) : (
        <canvas ref={ref} aria-label={'Vista previa de ' + doc.code} />
      )}
    </span>
  )
}

export function Docs({
  w,
  open,
  upload,
}: {
  w: Workspace
  open: (items: Item[]) => void
  upload: (d?: Doc) => void
}) {
  const [q, setQ] = useState('')
  const [folder, setFolder] = useState('')
  const [type, setType] = useState('')
  const [status, setStatus] = useState('current')
  const [sort, setSort] = useState<'code' | 'title' | 'rev' | 'pages'>('code')
  const [descending, reverse] = useState(false)
  const [filters, showFilters] = useState(false)
  const [grid, setGrid] = useState(false)
  const [selection, select] = useState<string[]>([])
  const docs = w.docs
  const canUpload = canUploadDocuments(w.user)
  const button = canUpload && (
    <button className="primary" onClick={() => upload()}>
      <Upload />
      Cargar documentos
    </button>
  )
  if (!docs.length)
    return (
      <section className="box first-doc">
        <span>
          <FolderOpen />
        </span>
        <h2>{canUpload ? 'Carga el primer documento' : 'Aún no hay documentos'}</h2>
        <p>
          {canUpload
            ? 'Selecciona uno o varios PDF. Revisa los datos sugeridos y completa lo que falte antes de guardar.'
            : 'Pide al administrador de la obra que habilite tu permiso para subir documentación.'}
        </p>
        {canUpload && (
          <>
            <div className="bar doc-buttons">{button}</div>
            <small>PDF sin contraseña · Hasta 16 MiB y {MAX_DOCUMENT_PAGES} páginas</small>
          </>
        )}
      </section>
    )
  const active = docs.filter((d) => d.current)
  const filtered = docs.filter(
    (d) =>
      (status === 'all' || d.current === (status === 'current')) &&
      (!type || type === d.type) &&
      clean([d.code, d.title, d.discipline, d.type, d.rev].join(' ')).includes(clean(q.trim())),
  )
  const folders = unique(docs.map((d) => d.discipline))
  const visible = filtered
    .filter((d) => !folder || folder === d.discipline)
    .sort(
      (a, b) =>
        (descending ? -1 : 1) *
        ((sort === 'pages' ? a.pages - b.pages : collator.compare(a[sort], b[sort])) ||
          collator.compare(a.code, b.code)),
    )
  const selected = selection.flatMap((id) => docs.filter((d) => d.id === id))
  const reset = () => {
    setQ('')
    setFolder('')
    setType('')
    setStatus('current')
  }
  const toggle = (id: string) =>
    select((old) => (old.includes(id) ? old.filter((v) => v !== id) : [...old, id].slice(0, 2)))
  const headings = { code: 'Código', title: 'Nombre', rev: 'Rev.', pages: 'Págs.' }
  const keys = Object.keys(headings) as (keyof typeof headings)[]
  const direction = descending ? 'descending' : 'ascending'
  const Arrow = descending ? ArrowDown : ArrowUp
  const choose = (key: typeof sort) => {
    reverse(key === sort ? !descending : key === 'pages')
    setSort(key)
  }
  const label = (d: Doc) => d.code + ' · Rev. ' + d.rev
  const check = (d: Doc) => (
    <input
      type="checkbox"
      aria-label={'Seleccionar ' + label(d)}
      disabled={!selection.includes(d.id) && selected.length >= 2}
      checked={selection.includes(d.id)}
      onChange={() => toggle(d.id)}
    />
  )
  const actions = (d: Doc) => (
    <div className={css.actions}>
      {d.current && canUpload && (
        <button onClick={() => upload(d)} title="Nueva revisión" aria-label={'Nueva revisión de ' + d.code}>
          <FileUp />
          <span className={css.sr}>Nueva revisión</span>
        </button>
      )}
      <a
        href={docItem(d).url}
        download={d.code + '-' + d.rev + '.pdf'}
        aria-label={'Descargar ' + label(d)}
        title="Descargar PDF"
      >
        <Download />
      </a>
    </div>
  )
  const fileName = (d: Doc) => (
    <span className={css.name}>
      {!grid && <FileText aria-hidden="true" />}
      <span>
        <b>{d.title}</b>
        <small>
          {d.code} · {d.type} · {d.discipline} · Rev. {d.rev} · {d.pages} pág.
        </small>
        {!d.current && <em>Anterior</em>}
      </span>
    </span>
  )
  const count = (name: string) =>
    name ? filtered.filter((d) => d.discipline === name).length : filtered.length
  const applied = type || status !== 'current'
  return (
    <section className={css.manager} aria-label="Explorador de documentos">
      <div className={css.bar}>
        <div className={css.path}>
          <button type="button" onClick={reset} title="Mostrar todos los archivos">
            <FolderOpen /> Archivos
          </button>
          {folder && (
            <>
              <ChevronRight aria-hidden="true" />
              <strong>{folder}</strong>
            </>
          )}
        </div>
        <SearchBox value={q} set={setQ} placeholder="Buscar archivos" />
        <div className={css.controls}>
          <button
            title="Filtros"
            aria-label="Filtros"
            aria-expanded={filters}
            aria-controls="document-filters"
            data-active={!!applied}
            onClick={() => showFilters(!filters)}
          >
            <SlidersHorizontal />
          </button>
          <div className={css.mode} role="group" aria-label="Visualización">
            <button
              aria-label="Vista de lista"
              title="Lista"
              aria-pressed={!grid}
              onClick={() => setGrid(false)}
            >
              <List />
            </button>
            <button
              aria-label="Vista de miniaturas"
              title="Miniaturas"
              aria-pressed={grid}
              onClick={() => setGrid(true)}
            >
              <LayoutGrid />
            </button>
          </div>
        </div>
        {button}
      </div>
      <div className={css.filter} id="document-filters" hidden={!filters}>
        <select aria-label="Tipo de documento" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Todos los tipos</option>
          {unique(docs.map((d) => d.type)).map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select aria-label="Estado de revisión" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="current">Vigentes</option>
          <option value="old">Anteriores</option>
          <option value="all">Todas las revisiones</option>
        </select>
        <select aria-label="Ordenar por" value={sort} onChange={(e) => choose(e.target.value as typeof sort)}>
          {keys.map((k) => (
            <option key={k} value={k}>
              {headings[k]}
            </option>
          ))}
        </select>
        <button onClick={() => reverse(!descending)} aria-label="Invertir orden">
          <Arrow /> {descending ? 'Descendente' : 'Ascendente'}
        </button>
      </div>
      <div className={css.body}>
        <div className={css.side} role="group" aria-label="Carpetas de especialidad">
          {['', ...folders].map((name) => (
            <button key={name} aria-pressed={folder === name} onClick={() => setFolder(name)}>
              {name ? <Folder /> : <Files />}
              <span>{name || 'Todos'}</span>
              <small>{count(name)}</small>
            </button>
          ))}
        </div>
        <div className={css.pane}>
          <select
            className={css.folderSelect}
            aria-label="Carpeta de especialidad"
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
          >
            {['', ...folders].map((name) => (
              <option key={name} value={name}>
                {name || 'Todos los archivos'} ({count(name)})
              </option>
            ))}
          </select>
          {(q || applied || selected.length > 0) && (
            <div className={css.selection}>
              {(q || applied) && (
                <button aria-label="Limpiar filtros" onClick={reset}>
                  <RotateCcw /> Limpiar filtros
                </button>
              )}
              {selected.map((d) => (
                <button
                  className={css.chip}
                  key={d.id}
                  onClick={() => toggle(d.id)}
                  aria-label={'Quitar ' + label(d)}
                >
                  {d.code} · {d.rev}
                  <X />
                </button>
              ))}
              {selected.length > 0 && (
                <button
                  className="primary"
                  disabled={selected.length !== 2}
                  onClick={() => open(selected.map(docItem))}
                >
                  <GitCompareArrows /> Comparar ({selected.length}/2)
                </button>
              )}
            </div>
          )}
          {!visible.length ? (
            <p className="empty">No hay archivos con estos filtros.</p>
          ) : grid ? (
            <ul className={css.grid}>
              {visible.map((d) => (
                <li className={'listrow ' + css.tile} key={d.id} data-selected={selection.includes(d.id)}>
                  {check(d)}
                  <button className={css.tileOpen} onClick={() => open([docItem(d)])}>
                    <Cover doc={d} />
                    {fileName(d)}
                  </button>
                  {actions(d)}
                </li>
              ))}
            </ul>
          ) : (
            <div className={css.scroll}>
              <table className={css.table}>
                <caption className={css.sr}>Archivos de {folder || w.site.name}</caption>
                <thead>
                  <tr>
                    <th scope="col">
                      <span className={css.sr}>Seleccionar para comparar</span>
                    </th>
                    {keys.map((key) => (
                      <th key={key} scope="col" aria-sort={key === sort ? direction : undefined}>
                        <button type="button" onClick={() => choose(key)}>
                          {headings[key]}
                          {sort === key && <Arrow aria-hidden="true" />}
                        </button>
                      </th>
                    ))}
                    <th scope="col">
                      <span className={css.sr}>Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((d) => (
                    <tr key={d.id} className="listrow" data-selected={selection.includes(d.id)}>
                      <td>{check(d)}</td>
                      <th scope="row">
                        <button onClick={() => open([docItem(d)])} title={d.title}>
                          {d.code}
                        </button>
                      </th>
                      <td>
                        <button
                          className={css.open}
                          onClick={() => open([docItem(d)])}
                          title={d.type + ' · ' + d.discipline + ' · ' + d.title}
                        >
                          {fileName(d)}
                        </button>
                      </td>
                      <td>
                        <span className={css.sr}>Rev. </span>
                        {d.rev}
                      </td>
                      <td>{d.pages}</td>
                      <td>{actions(d)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      <footer aria-live="polite">
        {visible.length} {visible.length === 1 ? 'archivo' : 'archivos'} ·{' '}
        {visible.reduce((sum, d) => sum + d.pages, 0)} pág. <span>{active.length} vigentes en la obra</span>
      </footer>
    </section>
  )
}
