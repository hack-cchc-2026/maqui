import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { Notice, Send } from './signature-notices'

const mailbox = z.email()
const settings = z.object({
  key: z.string().regex(/^re_[a-zA-Z0-9_-]+$/),
  from: mailbox,
  domain: z.hostname().optional(),
})

export function mailSettings(env: NodeJS.ProcessEnv = process.env) {
  if (env.RDIF_MODE !== 'account' || env.RDIF_TEST_NAME || env.RDIF_SIGNATURE_EMAIL !== '1') return
  const parsed = settings.safeParse({
    key: env.RESEND_API_KEY,
    from: env.RDIF_RESEND_FROM,
    domain: env.RDIF_ACCESS_HOST || undefined,
  })
  if (!parsed.success) {
    console.warn('RDI Facil · avisos desactivados. Revisa la configuración de Resend del servidor.')
    return
  }
  return parsed.data
}

const escapeHtml = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')

// Keep user-entered text on a single line, including in the subject header.
const oneLine = (text: string) => text.replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim()

function shortSubject(matter: string) {
  const chars = Array.from(matter)
  return chars.length > 100 ? chars.slice(0, 99).join('') + '…' : matter
}

export function taskMessage(notice: Exclude<Notice, { kind: 'Emisión' }>, domain?: string) {
  const site = oneLine(notice.site)
  const matter = oneLine(notice.subject) || 'Borrador sin asunto'
  const actor = oneLine(notice.actor)
  const office = notice.target === 'office'
  const step = office ? 'Oficina Técnica' : 'Administración de obra'
  const area = { field: 'Terreno', office: 'Oficina Técnica', admin: 'Administración de obra' }[
    notice.actorRole
  ]
  const by = actor + ' · ' + area
  const { title, intro, label } = {
    Firma: {
      title: 'Firma pendiente',
      intro: 'Tienes un borrador de RDI pendiente de firma en ' + step + '.',
      label: 'Firmado por',
    },
    'Derivación a Oficina Técnica': {
      title: 'RDI derivada a Oficina Técnica',
      intro:
        'Administración de obra te envió un borrador para revisión. Comprueba los antecedentes y completa la consulta antes de firmar.',
      label: 'Derivada por',
    },
    Devolución: {
      title: 'RDI devuelta para corrección',
      intro: office
        ? 'El borrador volvió a Oficina Técnica. Revisa el motivo en la ficha y guarda los cambios antes de volver a firmar.'
        : 'Te devolvieron el borrador. Revisa el motivo en la ficha y guarda los cambios antes de volver a enviarlo.',
      label: 'Devuelta por',
    },
  }[notice.kind]
  const subject = 'RDI Facil · ' + title + ' · ' + shortSubject(matter)
  const params = new URLSearchParams({
    tareas: notice.siteId,
    rdi: notice.rdiId,
    v: String(notice.version),
    etapa: notice.target,
    evento: String(notice.ordinal),
  })
  const url = domain ? 'https://' + domain + '/?' + params : undefined
  const action = url ? 'Abrir borrador' : 'Entra en RDI Facil y abre Mis tareas.'
  const footer = 'Si ya revisaste el borrador, puedes ignorar este aviso.'
  const text = [intro, 'Asunto · ' + matter, 'Obra · ' + site, label + ' · ' + by, action, url, footer]
    .filter(Boolean)
    .join('\n\n')
  const html = `<div lang="es" style="font:16px/1.5 Arial,sans-serif;color:#112e43;max-width:500px;margin:auto;padding:24px;overflow-wrap:anywhere">
    <strong style="color:#006b62">RDI Facil</strong>
    <h1 style="font-size:22px;margin:16px 0 8px">${title}</h1>
    <p>${intro}</p>
    <div style="background:#f2f7f7;border-left:3px solid #00796e;padding:14px 16px;margin:18px 0">
      <div style="font-size:13px;color:#526374">Asunto de la RDI</div>
      <strong style="font-size:18px">${escapeHtml(matter)}</strong>
      <p style="margin:12px 0 4px"><strong>Obra</strong> · ${escapeHtml(site)}</p>
      <div><strong>${label}</strong> · ${escapeHtml(by)}</div>
    </div>
    ${url ? '<a style="display:inline-block;padding:12px 18px;background:#006b62;color:#fff;border-radius:8px;font-weight:bold;text-decoration:none" href="' + escapeHtml(url) + '">' + action + '</a>' : action}
    <p style="font-size:13px;color:#526374;margin-top:24px">${footer}</p></div>`
  return { subject, text, html }
}

type IssuedNotice = Extract<Notice, { kind: 'Emisión' }>

// Leave room for the headers and message within Resend's 40 MB encoded limit.
export const fitsEmail = (bytes: number) => 4 * Math.ceil(bytes / 3) <= 39_900_000

function issuedMessage(notice: IssuedNotice) {
  const site = oneLine(notice.site)
  const matter = oneLine(notice.subject)
  const signer = oneLine(notice.actor)
  const filename = notice.folio + '.pdf'
  const attached = fitsEmail(notice.pdf.byteLength)
  const intro = attached
    ? 'Te adjuntamos el PDF final registrado en la obra.'
    : 'El PDF supera el tamaño permitido para adjuntos. En RDI Facil, abre el registro de RDI y descarga ' +
      notice.folio +
      '.'
  const title = notice.folio + ' emitida'
  const subject = 'RDI Facil · ' + title + ' · ' + shortSubject(matter)
  const text = [
    title,
    intro,
    'Asunto · ' + matter,
    'Obra · ' + site,
    'Emitida por · ' + signer,
    'Versión · ' + notice.version,
  ].join('\n\n')
  const html = `<div lang="es" style="font:16px/1.5 Arial,sans-serif;color:#112e43;max-width:500px;margin:auto;padding:24px;overflow-wrap:anywhere">
    <strong style="color:#006b62">RDI Facil</strong>
    <h1 style="font-size:22px;margin:16px 0 8px">${escapeHtml(title)}</h1>
    <p>${escapeHtml(intro)}</p>
    <div style="background:#f2f7f7;border-left:3px solid #00796e;padding:14px 16px;margin:18px 0">
      <div style="font-size:13px;color:#526374">Asunto de la RDI</div>
      <strong style="font-size:18px">${escapeHtml(matter)}</strong>
      <p style="margin:12px 0 4px"><strong>Obra</strong> · ${escapeHtml(site)}</p>
      <div><strong>Emitida por</strong> · ${escapeHtml(signer)}</div>
      <div><strong>Versión</strong> · ${notice.version}</div>
    </div>
    ${attached ? '<p style="font-size:14px;color:#526374">Adjunto · ' + escapeHtml(filename) + '</p>' : ''}
  </div>`
  return {
    subject,
    text,
    html,
    ...(attached && {
      attachments: [
        { filename, content: Buffer.from(notice.pdf).toString('base64'), content_type: 'application/pdf' },
      ],
    }),
  }
}

export function resendSender(config: z.infer<typeof settings>, request: typeof fetch = fetch): Send {
  return async (notice) => {
    if (!mailbox.safeParse(notice.email).success) return 'rejected'
    const issued = notice.kind === 'Emisión'
    if (
      issued &&
      (!/^RDI-\d+$/.test(notice.folio) ||
        createHash('sha256').update(notice.pdf).digest('hex') !== notice.sha256)
    )
      return 'rejected'
    try {
      const res = await request('https://api.resend.com/emails', {
        method: 'POST',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(issued ? 30000 : 10000),
        headers: {
          Authorization: 'Bearer ' + config.key,
          'Content-Type': 'application/json',
          'Idempotency-Key':
            (issued ? 'issue/' : notice.kind === 'Firma' ? 'signature/' : 'task/') + notice.id,
        },
        body: JSON.stringify({
          from: 'RDI Facil <' + config.from + '>',
          to: [notice.email],
          ...(issued ? issuedMessage(notice) : taskMessage(notice, config.domain)),
        }),
      })
      if (res.ok) return (await res.json())?.id ? 'accepted' : 'retry'
      await res.body?.cancel()
      return res.status >= 500 || [408, 409, 429].includes(res.status) ? 'retry' : 'rejected'
    } catch {
      // Never log provider responses, addresses, or authentication headers.
      return 'retry'
    }
  }
}
