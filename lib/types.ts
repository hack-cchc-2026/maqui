import type { RequestFields, FollowFields } from './rdi-form'
import type { Template } from './template'
export type Role = 'field' | 'office' | 'admin'
export const roles = {
  field: 'Jefe de terreno',
  office: 'Jefe de oficina técnica',
  admin: 'Administrador de obra',
}
export type Member = { id: string; name: string; role: Role; email?: string; canUpload?: boolean }
export type Site = { id: string; name: string }
export type Doc = {
  id: string
  code: string
  rev: string
  title: string
  type: string
  discipline: string
  pages: number
  current: boolean
}
export type Rect = [number, number, number, number] // x,y,width,height normalizados, desde arriba
export type Crop = { docId: string; page: number; rect: Rect }
export type Source = {
  docId: string
  code: string
  rev: string
  page: number
  rect?: Rect
  manualRect?: Rect // Encuadre humano, independiente de la región y marcas de Luna.
  attached?: true
  precedence?: true
  marks?: Rect[] // relativas al recorte, sin alterar el PDF original
  kind: 'used' | 'consulted' | 'discarded'
  note: string
  value?: string
  criterion?: string
}
export type Topic = { text: string; element: string; location: string; disciplines: string; subject: string }
export type ReasoningEffort = 'high' | 'medium'
export type LunaCall = {
  effort?: ReasoningEffort
  durationMs?: number
  stage: 'context' | 'research' | 'verification'
  status?: number
  input?: number
  output?: number
  total?: number
  cached?: number
  reasoning?: number
}
export type LunaUsage = {
  effort: 'high' | 'mixed'
  calls: LunaCall[]
  complete: boolean
  input: number
  output: number
  total: number
  cached: number | null
  reasoning: number | null
}
export type Finding = {
  usage?: LunaUsage
  timing?: { totalMs: number; stages: { name: string; count: number; durationMs: number }[] }
  attemptId?: string
  subject?: string
  verified?: boolean
  heightChecked?: true
  outcome: 'clear' | 'missing' | 'similar' | 'new' | 'review'
  summary: string
  question: string
  pending: string
  sources: Source[]
  match?: { id: string; folio: string; description: string }
  actions: string[]
}
export type Issue = Topic & {
  template?: Template
  id: string
  authorId: string
  finding?: Finding
  closed?: boolean
  context?: string
  clarification?: { previous: string; question: string; reply: string }
}
export type Content = Topic & {
  form?: RequestFields
  background: string
  question: string
  pending: string
  sources: Source[]
}
export type State = 'draft' | 'office' | 'admin' | 'returned' | 'approved' | 'issued' | 'closed'
export type Event = {
  by: Member
  at: string
  version: number
  action: string
  reason?: string
  follow?: FollowFields
}
export type Rdi = {
  id: string
  issueId: string
  author: Member
  state: State
  version: number
  content: Content
  versions: Content[]
  signatures: Event[]
  events: Event[]
  folio?: string
  issuedAt?: string
  updatedAt: string
  alerts: { cited: Doc; current: Doc }[]
}
export type PendingMember = { email: string; role: 'field' | 'office'; canUpload: boolean }
export type Account = { canCreate?: boolean; id: string; name: string; email: string }
export type Workspace = {
  template?: Template
  examples: boolean
  user: Member
  site: Site
  sites: Site[]
  members: Member[]
  pending?: PendingMember[]
  mode: 'demo' | 'supabase' | 'account'
  account?: Account
  ai: 'demo' | 'openai'
  model: string
  docs: Doc[]
  issues: Issue[]
  rdis: Rdi[]
}
export type Sample = { doc: Doc; bytes: Uint8Array }
export type IndexedPage = {
  page: number
  text: string
  ocr?: boolean
  terms: { items: string[]; elements: string[]; properties: string[]; forum: boolean }
}
export type Investigation = {
  loadIndex?: (ids: string[]) => Promise<Map<string, IndexedPage[]>>

  report?: (activity: string) => void
  issue: Issue
  docs: Doc[]
  issued: Rdi[]
  read: (id: string) => Promise<Uint8Array>
  crop?: Crop
}

export function canUploadDocuments(member: Member) {
  return member.role === 'admin' || (member.canUpload ?? member.role === 'office')
}

/** Oficina trabaja sobre una derivación administrativa o una firma de Terreno de la ronda actual. */
export function officePrepares(r: Rdi) {
  if (r.state !== 'office') return false
  if (r.author.role === 'admin') return true
  // La firma sigue en la versión recibida aunque Oficina guarde varias correcciones.
  return (
    r.author.role === 'field' && r.signatures.some((s) => s.by.role === 'field' && s.by.id === r.author.id)
  )
}

export function needsReferral(r: Rdi) {
  return r.author.role === 'admin' && (r.state === 'draft' || r.state === 'returned')
}

export function canReviewInOffice(members: Member[], author: Member) {
  return members.some((m) => m.role === 'office' && m.id !== author.id)
}
