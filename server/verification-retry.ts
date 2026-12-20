import { isDeepStrictEqual } from 'node:util'
import { serialize } from 'node:v8'
import type { Doc, Finding, Issue, Member, ReasoningEffort } from '../lib/types'
import type { Original } from './verification'

// Internal only. Do not put a proposal, model history or images in the public
// finding, database, logs or browser. No closures over SDK clients or sessions.
export type ReviewPacket = {
  result: Finding
  inputs: Original[]
  exclusions: Original[]
  calculations: string[]
  effort: ReasoningEffort
}
export type ReviewControl = {
  retry?: ReviewPacket
  suspend?: (packet: ReviewPacket) => void
}
type Binding = {
  site: string
  user: Pick<Member, 'id' | 'role'>
  issue: Omit<Issue, 'finding'>
  docs: Doc[]
}
type Entry = {
  binding: Binding
  attemptId: string
  packet: ReviewPacket
  until: number
  bytes: number
  timer: NodeJS.Timeout
}
const ttlMs = 15 * 60_000
const maxBytes = 64 * 1024 * 1024
const maxEntries = 12
const root = globalThis as typeof globalThis & { rdifReviewPackets?: Map<string, Entry> }
const pending = (root.rdifReviewPackets ??= new Map<string, Entry>())
const key = (site: string, id: string) => JSON.stringify([site, id])

export function reviewBinding(site: string, user: Member, issue: Issue, docs: Doc[]): Binding {
  const topic = { ...issue }
  delete topic.finding
  return { site, user: { id: user.id, role: user.role }, issue: topic, docs: docs.filter((d) => d.current) }
}
function forget(k: string) {
  const old = pending.get(k)
  if (old) clearTimeout(old.timer)
  pending.delete(k)
}
export function forgetReview(site: string, id: string) {
  forget(key(site, id))
}

export function saveReview(
  binding: Binding,
  attemptId: string,
  packet: ReviewPacket,
  until = Date.now() + ttlMs,
) {
  const k = key(binding.site, binding.issue.id)
  const bytes = serialize({ binding, packet }).byteLength
  if (bytes > maxBytes || until <= Date.now()) return
  forget(k)
  let total = bytes
  for (const entry of pending.values()) total += entry.bytes
  for (const [id, entry] of pending) {
    if (pending.size < maxEntries && total <= maxBytes) break
    total -= entry.bytes
    forget(id)
  }
  const timer = setTimeout(() => forget(k), Math.max(1, until - Date.now()))
  timer.unref()
  pending.set(k, { packet, binding, attemptId, until, bytes, timer })
}

function active(binding: Binding, attemptId: string) {
  const k = key(binding.site, binding.issue.id)
  const entry = pending.get(k)
  if (!entry || entry.attemptId !== attemptId) return
  if (entry.until <= Date.now()) {
    forget(k)
    return
  }
  if (!isDeepStrictEqual(binding, entry.binding)) return
  return entry
}

export function availableReview(site: string, user: Member, issue: Issue, docs: Doc[]) {
  const f = issue.finding
  if (issue.closed || f?.outcome !== 'review' || !f.attemptId || !pending.has(key(site, issue.id))) return
  return active(reviewBinding(site, user, issue, docs), f.attemptId)?.until
}

// A double click or an old tab cannot dispatch a second charge for this attempt.
export function takeReview(binding: Binding, attemptId: string) {
  const entry = active(binding, attemptId)
  if (!entry) return
  forgetReview(binding.site, binding.issue.id)
  return { packet: entry.packet, until: entry.until }
}
