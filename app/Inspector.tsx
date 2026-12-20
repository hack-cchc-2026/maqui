'use client'

import { useEffect, useRef, useState } from 'react'
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Building2,
  ChevronLeft,
  ChevronRight,
  FileText,
  Files,
  FolderOpen,
  History,
  LockKeyhole,
  Paperclip,
  RefreshCw,
  Search,
  SearchX,
  Sparkles,
  Users,
  X,
  ExternalLink,
} from 'lucide-react'
import { pageSize, tables, type DataPage, type DataRow, type TableName } from '../lib/inspector'
import type { Site } from '../lib/types'
import { fileUrl } from './common'
import css from './Inspector.module.css'

const icons = {
  revisions: FolderOpen,
  issues: Search,
  rdis: FileText,
  versions: History,
  evidence: Paperclip,
  usage: Sparkles,
  events: Activity,
  members: Users,
}
const names = Object.keys(tables) as TableName[]
const dates = new Intl.DateTimeFormat('es-CL', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Santiago',
})
const number = new Intl.NumberFormat('es-CL')
const decimal = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 1 })
function bytes(v: number) {
  if (v < 1024) return v + ' B'
  return v < 1048576 ? decimal.format(v / 1024) + ' KiB' : decimal.format(v / 1048576) + ' MiB'
}
function value(field: string, v: DataRow[string]) {
  if (v === null || v === '') return '—'
  if (typeof v === 'number') {
    if (field === 'Duración') return decimal.format(v / 1000) + ' s'
    if (field === 'Tamaño') return bytes(v)
    if (field === 'Versión') return 'v' + v
    return number.format(v)
  }
  if (['Fecha', 'Creación', 'Actualización', 'Emisión'].includes(field)) return dates.format(new Date(v))
  if (field === 'Respuesta requerida') return v.split('-').reverse().join('-')
  return v
}

function detailFile(table: TableName, row: DataRow) {
  const id = String(row['ID'])
  if (table === 'revisions') return fileUrl('doc', id)
  if (table === 'rdis' && row.Folio) return fileUrl('rdi', id)
  if (table === 'evidence' && row['ID de documento'])
    return fileUrl('doc', String(row['ID de documento'])) + '#page=' + Number(row['Página'])
}
function RecordDetail({ table, row, close }: { table: TableName; row: DataRow; close: () => void }) {
  const file = detailFile(table, row)
  const columns: readonly string[] = tables[table].columns
  const fields = [
    ...columns,
    ...Object.keys(row)
      .filter((k) => !columns.includes(k))
      .sort((a, b) => Number(a.startsWith('ID')) - Number(b.startsWith('ID'))),
  ]
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    back.current?.focus()
  }, [row])
  return (
    <aside
      aria-label="Detalle del registro"
      className={css.detail}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          close()
        }
      }}
    >
      <div>
        <b>Detalle del registro</b>
        <button type="button" ref={back} aria-label="Cerrar detalle" onClick={close}>
          <X />
        </button>
      </div>
      {file && (
        <a href={file} target="_blank" rel="noopener noreferrer">
          Abrir PDF <ExternalLink />
        </a>
      )}
      <dl>
        {fields.map((key) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value(key, row[key])}</dd>
          </div>
        ))}
      </dl>
    </aside>
  )
}

const initial = { page: 0, filter: '', search: '', sort: undefined as number | undefined, descending: false }
export default function Inspector({ site }: { site: Site }) {
  const [table, select] = useState<TableName>('revisions')
  const [query, setQuery] = useState(initial)
  const [draft, write] = useState('')
  const [reload, refresh] = useState(0)
  const [visible, setVisible] = useState(true)
  const [result, setResult] = useState<{ key: string; data?: DataPage; error?: string }>()
  const [selected, highlight] = useState<DataRow>()
  const trigger = useRef<HTMLButtonElement | null>(null)
  const def = tables[table]
  const payload = JSON.stringify({ siteId: site.id, table, ...query })
  const key = reload + payload
  const current = result?.key === key && visible ? result : undefined
  const data = current?.data
  const selection = data?.rows.find((row) => row === selected)
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / pageSize), query.page + 1)
  const Icon = icons[table]
  function choose(name: TableName) {
    select(name)
    write('')
    setQuery(initial)
    highlight(undefined)
  }
  function closeDetail() {
    highlight(undefined)
    requestAnimationFrame(() => trigger.current?.focus())
  }
  useEffect(() => {
    if (draft === query.search) return
    const timer = setTimeout(() => setQuery((old) => ({ ...old, search: draft, page: 0 })), 250)
    return () => clearTimeout(timer)
  }, [draft, query.search])
  // Do not retain a private view when the user switches tabs or signs out elsewhere.
  useEffect(() => {
    const changed = () => {
      if (document.hidden) {
        setResult(undefined)
        highlight(undefined)
      }
      setVisible(!document.hidden)
    }
    document.addEventListener('visibilitychange', changed)
    return () => document.removeEventListener('visibilitychange', changed)
  }, [])
  useEffect(() => {
    if (!visible) return
    const controller = new AbortController()
    async function read() {
      try {
        const response = await fetch('/api/inspector', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
        })
        if (!response.ok) {
          const message =
            response.status === 401
              ? 'Tu sesión venció. Vuelve a iniciar sesión.'
              : response.status === 403
                ? 'Acceso restringido. Comprueba tu cuenta, la obra y la conexión local.'
                : 'No se pudo consultar la tabla. Inténtalo nuevamente.'
          if (!controller.signal.aborted) setResult({ key, error: message })
          return
        }
        const data: DataPage = await response.json()
        if (!controller.signal.aborted) setResult({ key, data })
      } catch {
        if (!controller.signal.aborted) setResult({ key, error: 'No se pudo conectar con la base local.' })
      }
    }
    void read()
    return () => controller.abort()
  }, [payload, key, visible])
  const total = data?.total ?? 0
  const count = result?.data?.counts
  const filters = Array.from(new Set([...(data?.options ?? []), query.filter].filter(Boolean)))
  return (
    <div className={css.shell}>
      <div className={css.side}>
        <div className={css.site}>
          <Building2 />
          <strong>{site.name}</strong>
        </div>
        <div className={css.local}>
          <LockKeyhole /> Local · Solo lectura
        </div>
        <div className={css.tabs} role="navigation" aria-label="Tablas de la obra">
          {names.map((name) => {
            const Glyph = icons[name]
            return (
              <button
                key={name}
                aria-current={name === table ? 'page' : undefined}
                onClick={() => choose(name)}
              >
                <Glyph aria-hidden="true" />
                {tables[name].label}
                <span aria-hidden="true">{count ? number.format(count[name]) : '–'}</span>
              </button>
            )
          })}
        </div>
        <div className={css.disk}>
          <Files />
          Archivos de la obra <b>{result?.data ? bytes(result.data.bytes) : '—'}</b>
        </div>
      </div>
      <section className={css.body} aria-label={def.label}>
        <div className={css.head}>
          <h3>
            <Icon aria-hidden="true" />
            {def.label}
          </h3>
          <button
            title="Actualizar tabla"
            aria-label="Actualizar tabla"
            onClick={() => refresh((n) => n + 1)}
          >
            <RefreshCw />
          </button>
        </div>
        {table === 'usage' && (
          <div className={css.explanation}>
            <strong>
              {data?.tokens == null
                ? 'Sin total registrado'
                : number.format(data.tokens) + ' tokens registrados'}
            </strong>
            {' · '}Último resultado guardado por investigación en esta obra.{' '}
            {data?.partial ? data.partial + ' con medición parcial o sin datos.' : ''}
          </div>
        )}
        {table === 'evidence' && (
          <div className={css.explanation}>
            Fuentes del último resultado de cada investigación, incluidas las descartadas.
          </div>
        )}
        <div className={css.tools}>
          <label>
            <Search />
            <input
              aria-label="Buscar en la tabla"
              type="search"
              placeholder="Buscar…"
              value={draft}
              maxLength={120}
              onChange={(e) => write(e.target.value)}
            />
          </label>
          <select
            aria-label={'Filtrar por ' + def.filter}
            value={query.filter}
            onChange={(e) => setQuery({ ...query, page: 0, filter: e.target.value })}
          >
            <option value="">{def.filter} · Todos</option>
            {filters.map((v) => (
              <option value={v} key={v}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div className={css.scroller} key={key} aria-busy={!current}>
          {current?.error ? (
            <div className={css.empty} role="alert">
              <p>{current.error}</p>
              <button className="secondary" onClick={() => refresh((n) => n + 1)}>
                Reintentar
              </button>
            </div>
          ) : !data ? (
            <div className={css.empty} role="status">
              Consultando registros…
            </div>
          ) : !data.rows.length ? (
            <div className={css.empty}>
              <SearchX />
              <b>{draft || query.filter ? 'Sin coincidencias' : 'Sin registros en esta vista'}</b>
              {(draft || query.filter || query.page > 0) && (
                <button className="link" onClick={() => choose(table)}>
                  Limpiar filtros
                </button>
              )}
            </div>
          ) : (
            <table aria-label={def.label}>
              <thead>
                <tr>
                  {def.columns.map((col, i) => (
                    <th
                      scope="col"
                      key={col}
                      aria-sort={i === query.sort ? (query.descending ? 'descending' : 'ascending') : 'none'}
                    >
                      <button
                        onClick={() =>
                          setQuery({
                            ...query,
                            page: 0,
                            sort: i,
                            descending: query.sort === i && !query.descending,
                          })
                        }
                      >
                        {col}
                        {query.sort === i && (query.descending ? <ArrowDown /> : <ArrowUp />)}
                      </button>
                    </th>
                  ))}
                  <th aria-label="Detalle" />
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => {
                  const open = (btn: HTMLButtonElement) => {
                    trigger.current = btn
                    highlight(row)
                  }
                  return (
                    <tr
                      key={row.ID}
                      data-active={row === selection}
                      onClick={(e) => open(e.currentTarget.querySelector('button')!)}
                    >
                      {def.columns.map((col, i) => {
                        const text = value(col, row[col])
                        return (
                          <td key={col} title={text} data-number={typeof row[col] === 'number'}>
                            {i === 0 ? (
                              <button type="button" aria-label={'Ver detalle de ' + text}>
                                {text}
                              </button>
                            ) : col === 'Estado' || col === 'Medición' || col === 'Tipo' ? (
                              <span className={css.state} data-status={text}>
                                {text}
                              </span>
                            ) : (
                              text
                            )}
                          </td>
                        )
                      })}
                      <td>
                        <ChevronRight aria-hidden="true" />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
        <footer>
          <span aria-live="polite">
            {data &&
              (data.rows.length
                ? query.page * pageSize +
                  1 +
                  '–' +
                  (query.page * pageSize + data.rows.length) +
                  ' de ' +
                  number.format(total)
                : '0 registros')}
          </span>
          <button
            disabled={!data || !query.page}
            aria-label="Página anterior"
            onClick={() => setQuery({ ...query, page: query.page - 1 })}
          >
            <ChevronLeft />
          </button>
          <span>{current ? query.page + 1 + ' / ' + pages : '…'}</span>
          <button
            disabled={!data || query.page + 1 >= pages}
            aria-label="Página siguiente"
            onClick={() => setQuery({ ...query, page: query.page + 1 })}
          >
            <ChevronRight />
          </button>
        </footer>
      </section>
      {selection && <RecordDetail table={table} row={selection} close={closeDetail} />}
    </div>
  )
}
