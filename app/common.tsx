import { openingExample, multipleExample } from '@/lib/examples'
import { useEffect, useRef, type ReactNode } from 'react'
import {
  X,
  ChevronRight,
  FileText,
  Layers,
  BookOpen,
  Search,
  ArrowUpRight,
  PanelRightClose,
  FolderOpen,
} from 'lucide-react'
import {
  roles,
  type Role,
  type Doc,
  type Member,
  type Content,
  type Source,
  type Rdi,
  type State,
} from '@/lib/types'
import { useState } from 'react'

export const statuses: Record<State, string> = {
  draft: 'Borrador',
  office: 'Revisión de oficina',
  admin: 'En administración',
  returned: 'Devuelta',
  approved: 'Aprobada',
  issued: 'Emitida',
  closed: 'Cerrada',
}
export const outcomes = {
  missing: 'Información insuficiente',
  new: 'Nueva RDI sugerida',
  clear: 'Aclaración encontrada',
  similar: 'RDI similar existente',
}
export const fields: Record<Exclude<keyof Content, 'sources'>, string> = {
  subject: 'Asunto',
  element: 'Elemento',
  location: 'Ubicación',
  disciplines: 'Especialidades',
  text: 'Observación del profesional',
  background: 'Antecedentes',
  question: 'Consulta formal',
  pending: 'Información pendiente',
}
export type Key = keyof typeof fields
export const samples = [
  ['Ancho del vano V-01', 'Contrastar arquitectura y estructuras', openingExample],
  [
    'Piso del baño',
    'Revisar las especificaciones técnicas',
    '¿Qué material de piso se especificó para el baño del depto. 304 en el piso 3 de la torre B?',
  ],
  ['Tres observaciones en terreno', 'Separar y revisar cada problema', multipleExample],
]
export function when(at: string) {
  return new Date(at).toLocaleString('es-CL', {
    timeZone: 'America/Santiago',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}
export function task(r: Rdi, m: Member) {
  return r.state === 'draft' || r.state === 'returned'
    ? r.author.id === m.id
    : r.state === 'office'
      ? m.role === 'office'
      : ['admin', 'approved'].includes(r.state) && m.role === 'admin'
}
export function nextRole(r: Rdi) {
  return r.state === 'draft' || r.state === 'returned'
    ? r.author.name
    : r.state === 'office'
      ? roles.office
      : ['admin', 'approved'].includes(r.state)
        ? roles.admin
        : ''
}
export const clean = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
export const fileUrl = (kind: 'doc' | 'rdi' | 'preview', id: string) =>
  '/api/file?' + kind + '=' + encodeURIComponent(id)
export function Pill({ state }: { state: State }) {
  return <span className={'pill ' + state}>{statuses[state]}</span>
}
export function Avatar({ user }: { user: Member }) {
  return (
    <span className={'avatar ' + user.role}>
      {user.name
        .split(' ')
        .map((x) => x[0])
        .join('')
        .slice(0, 2)}
    </span>
  )
}
export function Modal({
  children,
  title,
  close,
  wide = false,
}: {
  children: ReactNode
  title: string
  close: () => void
  wide?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={dialog}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="modal">
        <div className="heading">
          <h2>{title}</h2>
          <button className="icon" onClick={close} aria-label="Cerrar">
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function SearchBox({
  value,
  set,
  placeholder,
}: {
  value: string
  set: (s: string) => void
  placeholder: string
}) {
  return (
    <label className="search">
      <Search />
      <input
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  )
}
export function DocIcon({ doc }: { doc: Doc }) {
  const Icon = doc.type === 'Plano' ? Layers : doc.type === 'Referencia' ? BookOpen : FileText
  return (
    <span
      className={
        'docicon ' + (doc.type !== 'Plano' ? 'ref' : doc.discipline === 'Estructuras' ? 'struct' : '')
      }
    >
      <Icon />
    </span>
  )
}
export function Library({
  docs,
  open,
  more,
  hide,
}: {
  docs: Doc[]
  open: (d: Doc) => void
  more: () => void
  hide: () => void
}) {
  const [q, set] = useState('')
  const list = docs
    .filter((d) => d.current && clean(Object.values(d).join(' ')).includes(clean(q)))
    .sort((a, b) => order(a) - order(b))
  function order(d: Doc) {
    return ['A-103', 'E-203', 'EETT', 'A-107', 'D-108'].indexOf(d.code) === -1
      ? 8
      : ['A-103', 'E-203', 'EETT', 'A-107', 'D-108'].indexOf(d.code)
  }
  return (
    <aside className="library box">
      <div className="heading">
        <h2>
          <FolderOpen />
          Documentos de obra
        </h2>
        <button className="icon" aria-label="Ocultar documentos" onClick={hide}>
          <PanelRightClose />
        </button>
      </div>
      <SearchBox value={q} set={set} placeholder="Buscar documento" />
      <div className="doclist">
        {list.slice(0, 5).map((d) => (
          <button className="docrow" key={d.id} onClick={() => open(d)}>
            <DocIcon doc={d} />
            <span className="grow">
              <b>
                {d.code} <span className="rev">Rev. {d.rev}</span>
              </b>
              <small>{d.title}</small>
            </span>
            <ChevronRight />
          </button>
        ))}
        {list.length === 0 && <p className="empty">Sin documentos para esta búsqueda.</p>}
      </div>
      <button className="link" onClick={more}>
        Ver documentación <ArrowUpRight />
      </button>
    </aside>
  )
}
export type Item = {
  url: string
  label: string
  page: number
  docId?: string
  rect?: Source['rect']
  criterion?: string
}
export const docItem = (d: Doc): Item => ({
  url: fileUrl('doc', d.id),
  label: d.code + ' · Rev. ' + d.rev,
  page: 1,
  docId: d.id,
})
export const sourceItem = (s: Source): Item => ({
  url: fileUrl('doc', s.docId),
  label: s.code + ' · Rev. ' + s.rev,
  page: s.page,
  rect: s.rect,
  docId: s.docId,
  criterion: [s.value, s.criterion].filter(Boolean).join(' · '),
})
export function Track({ r }: { r: Rdi }) {
  const path: Role[] = r.author.role === 'field' ? ['field', 'office', 'admin'] : ['office', 'admin']
  return (
    <section className="box route">
      <h2>Aprobaciones</h2>
      {path.map((role, i) => {
        const event = r.signatures.find((s) => s.by.role === role)
        const current =
          r.state !== 'closed' && r.state !== 'issued' && r.state !== 'approved' && i === r.signatures.length
        return (
          <div className={'step ' + (event ? 'signed' : current ? 'active' : '')} key={role}>
            <span>{event ? '✓' : i + 1}</span>
            <div>
              <b>{roles[role]}</b>
              <small>
                {event
                  ? event.by.name + ' · v' + event.version + ' · ' + when(event.at)
                  : current
                    ? 'Firma pendiente'
                    : r.state === 'closed'
                      ? 'Sin emisión'
                      : 'En espera'}
              </small>
            </div>
          </div>
        )
      })}
      <p className="muted">Cada aprobación interna corresponde a la versión revisada.</p>
    </section>
  )
}
