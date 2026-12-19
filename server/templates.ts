import { labels, type Template } from '../lib/template'
import type { Rdi, Source } from '../lib/types'
import { readFileBytes, storeFile, type Scope } from './db'
import { allowed, ensure, Problem, type Command } from './input'
import { inspectPdf, renderRdi } from './pdf'
import { renderCorporate, validateTemplatePdf } from './template-pdf'

export async function activeTemplate({ q, site }: Scope) {
  const [row] = await q<{ settings: Template | null }>(
    'select settings from rdif.templates where site_id=$1',
    [site.id],
  )
  return row?.settings ?? undefined
}

export async function changeTemplate(
  ctx: Scope,
  input: Extract<Command, { action: 'template' | 'standard' }>,
) {
  const { q, site, user } = ctx
  allowed(user.role === 'admin')
  const current = await activeTemplate(ctx)
  ensure(
    (current?.id ?? '') === input.previous,
    'Otra persona cambió la plantilla. Actualiza Documentación antes de continuar.',
  )
  let next: Template | undefined
  if (input.action === 'template') {
    const bytes = new Uint8Array(await input.file.arrayBuffer())
    try {
      await validateTemplatePdf(bytes)
    } catch {
      throw new Problem('Usa un PDF válido de una página, sin rotación ni contraseña y de hasta 16 MiB.', 422)
    }
    const id = crypto.randomUUID()
    next = { id, name: input.name, style: input.style, boxes: input.boxes }
    await storeFile(ctx, id, bytes, 'documents')
  }
  await q(
    `insert into rdif.templates(site_id,file_id,settings,updated_by) values($1,$2,$3::text::jsonb,$4)
    on conflict(site_id) do update set file_id=excluded.file_id,settings=excluded.settings,
    updated_by=excluded.updated_by,updated_at=now()`,
    [site.id, next?.id ?? null, next ? JSON.stringify(next) : null, user.id],
  )
}

export async function renderForSite(ctx: Scope, r: Rdi, template?: Template) {
  const readDetail = async (s: Source) => {
    ensure(s.rect, 'Faltan las coordenadas del recorte.', 422)
    const bytes = await readFileBytes(ctx, s.docId)
    return (await inspectPdf(bytes, s.page, s.rect)).image
  }
  if (!template) return renderRdi(r, ctx.site, false, readDetail)
  return renderCorporate(r, ctx.site, template, await readFileBytes(ctx, template.id), readDetail)
}

// Solo indicaciones de formato del catálogo cerrado. Ni el fichero ni su nombre son instrucciones.
export function writingGuide(template?: Template) {
  if (!template) return ''
  const tone = {
    formal: 'Usa redacción formal e impersonal. Formula la consulta como una solicitud de aclaración.',
    direct:
      'Sé breve y directo. Resume los antecedentes en dos frases cortas y formula una pregunta concisa.',
    technical:
      'Detalla el elemento, la ubicación y los datos verificables de cada especialidad. Distingue observación y evidencia.',
  }[template.style]
  const fields = template.boxes.map((b) => labels[b.field]).join(', ')
  const space = template.boxes.find((b) => b.field === 'question')!.rect
  return (
    '\nFormato de la obra. ' +
    tone +
    ' Campos en la portada: ' +
    fields +
    '. Redacta solo los campos de la propuesta. El sistema completa identidades, folio, fechas y firmas. ' +
    (space[2] * space[3] < 0.07 ? 'El espacio de consulta es reducido. Usa una sola oración breve. ' : '') +
    'Conserva las limitaciones técnicas y las citas aunque se necesite un anexo.'
  )
}
