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

export function signatureMessage(notice: Notice, domain?: string) {
  const site = oneLine(notice.site)
  const matter = oneLine(notice.subject)
  const signer = oneLine(notice.signer)
  const office = notice.target === 'office'
  const step = office ? 'Oficina Técnica' : 'Administración de obra'
  const signedBy = signer + ' · ' + (office ? 'Terreno' : 'Oficina Técnica')
  const chars = Array.from(matter)
  const subject =
    'RDI Facil · Firma pendiente · ' + (chars.length > 100 ? chars.slice(0, 99).join('') + '…' : matter)
  const intro = 'Tienes un borrador de RDI pendiente de firma en ' + step + '.'
  const params = new URLSearchParams({
    tareas: notice.siteId,
    rdi: notice.rdiId,
    v: String(notice.version),
    etapa: notice.target,
  })
  const url = domain ? 'https://' + domain + '/?' + params : undefined
  const action = url ? 'Abrir borrador' : 'Entra en RDI Facil y abre Mis tareas.'
  const footer = 'Si ya revisaste el borrador, puedes ignorar este aviso.'
  const text = [
    intro,
    'Asunto · ' + matter,
    'Obra · ' + site,
    'Firmado por · ' + signedBy,
    action,
    url,
    footer,
  ]
    .filter(Boolean)
    .join('\n\n')
  const html = `<div lang="es" style="font:16px/1.5 Arial,sans-serif;color:#112e43;max-width:500px;margin:auto;padding:24px;overflow-wrap:anywhere">
    <strong style="color:#006b62">RDI Facil</strong>
    <h1 style="font-size:22px;margin:16px 0 8px">Firma pendiente</h1>
    <p>${intro}</p>
    <div style="background:#f2f7f7;border-left:3px solid #00796e;padding:14px 16px;margin:18px 0">
      <div style="font-size:13px;color:#526374">Asunto de la RDI</div>
      <strong style="font-size:18px">${escapeHtml(matter)}</strong>
      <p style="margin:12px 0 4px"><strong>Obra</strong> · ${escapeHtml(site)}</p>
      <div><strong>Firmado por</strong> · ${escapeHtml(signedBy)}</div>
    </div>
    ${url ? '<a style="display:inline-block;padding:12px 18px;background:#006b62;color:#fff;border-radius:8px;font-weight:bold;text-decoration:none" href="' + escapeHtml(url) + '">' + action + '</a>' : action}
    <p style="font-size:13px;color:#526374;margin-top:24px">${footer}</p></div>`
  return { subject, text, html }
}

export function resendSender(config: z.infer<typeof settings>, request: typeof fetch = fetch): Send {
  return async (notice) => {
    if (!mailbox.safeParse(notice.email).success) return 'rejected'
    try {
      const res = await request('https://api.resend.com/emails', {
        method: 'POST',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
        headers: {
          Authorization: 'Bearer ' + config.key,
          'Content-Type': 'application/json',
          'Idempotency-Key': 'signature/' + notice.id,
        },
        body: JSON.stringify({
          from: 'RDI Facil <' + config.from + '>',
          to: [notice.email],
          ...signatureMessage(notice, config.domain),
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
