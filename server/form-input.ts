import { z } from 'zod'
import { impacts, outcomes, priorities } from '../lib/rdi-form'
export const emissionFields = z.strictObject({
  priority: z.enum(priorities),
  required: z.iso.date(),
})
const line = z
  .string()
  .trim()
  .max(160)
  .regex(/^[^\p{Cc}\p{Cs}\p{Zl}\p{Zp}]*$/u)
const pages = z.string().regex(/^(?:0|[1-9]\d{0,3})?$/)
const day = z.union([z.literal(''), z.iso.date()])
const notes = z.string().trim().max(1500)
export const requestFields = z
  .strictObject({
    company: line,
    projectId: line,
    contract: line,
    contractId: line,
    recipient: line,
    references: notes,
    priority: z.enum(['', ...priorities]),
    required: day,
    attachments: notes,
    pages,
    impacts: z
      .array(z.enum(impacts))
      .max(3)
      .refine((v) => new Set(v).size === v.length),
    impactNote: notes,
  })
  .partial()
export const followFields = z
  .strictObject({
    answer: z.string().trim().min(1).max(5000),
    responder: line.min(1),
    date: z.iso.date(),
    position: line.optional(),
    signature: line.optional(),
    attachments: notes.optional(),
    pages: pages.optional(),
    outcome: z.enum(['', ...outcomes]).optional(),
    reviewer: line.optional(),
    reviewDate: day.optional(),
    review: notes.optional(),
    newRdi: z.boolean().optional(),
    modifies: z.boolean().optional(),
    distribution: z
      .array(z.strictObject({ name: line.min(1), date: day, signature: line }))
      .max(24)
      .optional(),
  })
  .refine((v) => !v.reviewDate || v.reviewDate >= v.date)
