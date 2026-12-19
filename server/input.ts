import { z } from 'zod'

export class Problem extends Error {
  constructor(
    message: string,
    readonly status = 409,
  ) {
    super(message)
  }
}
export function ensure(condition: unknown, message: string, status?: number): asserts condition {
  if (!condition) throw new Problem(message, status)
}
export function allowed(condition: unknown): asserts condition {
  ensure(condition, 'No tienes permiso para realizar esta acción en esta obra.', 403)
}

const id = z.string().trim().min(1).max(160)
const name = z
  .string()
  .trim()
  .regex(/^[^\p{Cc}\p{Cs}\p{Zl}\p{Zp}]*$/u)
const memberName = name.max(80)
const text = z.string().trim().min(1).max(5000)
const field = z.string().max(5000)
const unit = z.number().min(0).max(1)
const rect = z
  .tuple([unit, unit, unit, unit])
  .refine(([x, y, w, h]) => w > 0 && h > 0 && x + w <= 1.000001 && y + h <= 1.000001)
const region = { docId: id, page: z.number().int().min(1).max(100), rect }
const source = z.strictObject({
  ...region,
  rect: rect.optional(),
  code: id,
  rev: id,
  kind: z.literal('used'),
  note: field,
  value: field.optional(),
  criterion: field.optional(),
})
const content = z.strictObject({
  subject: field,
  location: field,
  element: field,
  disciplines: field,
  text: field,
  background: field,
  question: field,
  pending: field,
  sources: z.array(source).max(64),
})
const auth = { userId: id, siteId: id }
const target = { ...auth, id }
const expected = {
  ...target,
  version: z.number().int().positive(),
  state: z.enum(['draft', 'office', 'admin', 'returned', 'approved', 'issued', 'closed']),
}
const role = z.enum(['field', 'office'])
export const command = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('createSite'),
    name: name.min(1).max(120),
    names: z.strictObject({ field: memberName, office: memberName, admin: memberName }).optional(),
  }),
  z.strictObject({
    action: z.literal('signup'),
    name: memberName.min(1),
    email: z.email(),
    password: z.string().min(10).max(128),
  }),
  z.strictObject({ action: z.literal('newSite'), name: name.min(1).max(120) }),
  z.strictObject({
    action: z.literal('assignMember'),
    ...auth,
    email: z.email(),
    role,
    canUpload: z.boolean().optional(),
  }),
  z.strictObject({ action: z.literal('cancelMember'), ...auth, email: z.email() }),
  z.strictObject({
    action: z.literal('changeMember'),
    ...target,
    role: role.or(z.literal('inactive')),
    canUpload: z.boolean().optional(),
  }),
  z.strictObject({ action: z.literal('login'), email: z.email(), password: z.string().min(1).max(1024) }),
  z.strictObject({ action: z.literal('logout'), userId: id.optional(), siteId: id.optional() }),
  z.strictObject({ action: z.literal(['profile', 'site', 'create', 'dismiss']), ...target }),
  z.strictObject({ action: z.literal('split'), ...auth, text, requestId: z.uuid() }),
  z.strictObject({ action: z.literal('context'), ...target, text }),
  z.strictObject({ action: z.literal('analyze'), ...target, crop: z.strictObject(region).optional() }),
  z.strictObject({ action: z.literal('save'), ...expected, content }),
  z.strictObject({ action: z.literal(['sign', 'issue']), ...expected }),
  z.strictObject({ action: z.literal(['return', 'close']), ...expected, reason: text }),
  z.strictObject({
    action: z.literal('justify'),
    ...expected,
    reason: text,
    currentIds: z.array(id).min(1).max(64),
  }),
  z.strictObject({
    action: z.literal('upload'),
    ...auth,
    file: z
      .file()
      .min(5)
      .max(16 * 1024 * 1024),
    code: id.toUpperCase(),
    rev: id.toUpperCase(),
    title: id,
    type: id,
    discipline: id,
  }),
])
export type Command = z.infer<typeof command>
export type Action = Extract<Command, { version: number }>
