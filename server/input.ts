import { validRect } from '../lib/evidence'
import { MAX_DOCUMENT_PAGES } from '../lib/document-limits'
import { labels } from '../lib/template'
import { requestFields, followFields, emissionFields } from './form-input'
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
const templateBoxes = z
  .string()
  .max(8192)
  .transform((value, ctx) => {
    try {
      return JSON.parse(value) as unknown
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Configuración inválida' })
      return z.NEVER
    }
  })
  .pipe(
    z
      .array(
        z.strictObject({
          field: z.enum(Object.keys(labels) as [keyof typeof labels, ...(keyof typeof labels)[]]),
          rect: rect.refine(([, , w, h]) => w >= 0.03 && h >= 0.015),
        }),
      )
      .min(2)
      .max(Object.keys(labels).length)
      .refine((boxes) => {
        const fields = new Set(boxes.map((b) => b.field))
        return (
          fields.has('subject') &&
          fields.has('question') &&
          fields.size === boxes.length &&
          boxes.every(({ rect: [x, y, w, h] }, i) =>
            boxes
              .slice(0, i)
              .every(
                ({ rect: [a, b, c, d] }) =>
                  x + w <= a + 1e-6 || a + c <= x + 1e-6 || y + h <= b + 1e-6 || b + d <= y + 1e-6,
              ),
          )
        )
      }),
  )
const region = { docId: id, page: z.number().int().min(1).max(MAX_DOCUMENT_PAGES), rect }
const framing = {
  ...region,
  rect: rect.refine(validRect),
  index: z.number().int().nonnegative(),
}
const source = z.strictObject({
  ...region,
  rect: rect.optional(),
  manualRect: framing.rect.optional(),
  attached: z.literal(true).optional(),
  precedence: z.literal(true).optional(),
  marks: z.array(rect).min(1).max(6).optional(),
  annotations: z
    .array(
      z.strictObject({
        kind: z.enum(['discrepancia', 'confirmar', 'referencia']),
        label: z.string().min(1).max(80),
        rect,
        badge: z.tuple([unit, unit]),
      }),
    )
    .min(1)
    .max(6)
    .optional(),
  code: id,
  rev: id,
  kind: z.literal('used'),
  note: field,
  value: field.optional(),
  criterion: field.optional(),
})
const content = z.strictObject({
  form: requestFields.optional(),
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
const textSnapshot = z.string().min(1).max(450000)
const documentFields = { code: id.toUpperCase(), rev: id.toUpperCase(), title: id, type: id, discipline: id }
const pdfFile = z
  .file()
  .min(5)
  .max(16 * 1024 * 1024)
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
  z.strictObject({
    action: z.literal('template'),
    ...auth,
    previous: z.union([z.literal(''), z.uuid()]),
    file: z
      .file()
      .min(5)
      .max(16 * 1024 * 1024),
    name: name.min(1).max(160),
    style: z.enum(['formal', 'direct', 'technical']),
    boxes: templateBoxes,
  }),
  z.strictObject({ action: z.literal('standard'), ...auth, previous: z.uuid() }),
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
  z.strictObject({ action: z.literal(['profile', 'site', 'dismiss']), ...target }),
  z.strictObject({
    action: z.literal('deleteClosed'),
    ...target,
    draft: z.strictObject({ id, version: z.number().int().positive() }).nullable(),
  }),
  z.strictObject({
    action: z.literal('create'),
    ...target,
    forward: z.literal(true).optional(),
    attemptId: z.uuid().optional(),
  }),
  z.strictObject({ action: z.literal('split'), ...auth, text, requestId: z.uuid() }),
  z.strictObject({ action: z.literal('context'), ...target, text }),
  z.strictObject({
    action: z.literal('analyze'),
    attemptId: z.uuid().optional(),
    retryVerification: z.uuid().optional(),
    ...target,
    crop: z.strictObject(region).optional(),
  }),
  z.strictObject({
    action: z.literal('follow'),
    ...target,
    events: z.number().int().nonnegative(),
    follow: followFields,
  }),
  z.strictObject({
    action: z.literal('cropFinding'),
    ...target,
    ...framing,
    attemptId: z.uuid().nullable(),
    previous: framing.rect.nullable(),
  }),
  z.strictObject({ action: z.literal('cropDraft'), ...expected, ...framing }),
  z.strictObject({ action: z.literal('save'), ...expected, content }),
  z.strictObject({ action: z.literal(['sign', 'forward']), ...expected }),
  z.strictObject({ action: z.literal('issue'), ...expected, emission: emissionFields }),
  z.strictObject({ action: z.literal(['return', 'close']), ...expected, reason: text }),
  z.strictObject({
    action: z.literal('justify'),
    ...expected,
    reason: text,
    currentIds: z.array(id).min(1).max(64),
  }),
  z.strictObject({
    action: z.literal('deleteDocument'),
    ...target,
    previous: textSnapshot,
    promote: id.optional(),
  }),
  z.strictObject({
    action: z.literal('editDocument'),
    ...target,
    previous: textSnapshot,
    ...documentFields,
    file: pdfFile.optional(),
  }),
  z.strictObject({ action: z.literal('upload'), ...auth, ...documentFields, file: pdfFile }),
])
export type Command = z.infer<typeof command>
export type Action = Extract<Command, { version: number }>
