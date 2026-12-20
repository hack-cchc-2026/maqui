import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as pause } from 'node:timers/promises'
import type { Rdi } from '../lib/types'
import { localTransaction, closeLocal, signatureMailer } from '../server/db'
import { checkInspector } from './inspector'
import { download, execute } from '../server/service'
import { fitsEmail, mailSettings } from '../server/signature-email'

export async function checkNotices() {
  const folder = await mkdtemp(join(tmpdir(), 'rdif-firmas-'))
  const previous = process.env
  const original = globalThis.fetch
  const sent: {
    key: string | null
    body: {
      attachments?: { filename: string; content_type: string; content: string }[]
      to: string[]
      html: string
      text: string
      subject: string
    }
  }[] = []
  try {
    process.env = {
      ...previous,
      RDIF_MODE: 'account',
      RDIF_DATA_DIR: folder,
      RDIF_TEST_NAME: '',
      RDIF_SIGNATURE_EMAIL: '1',
      RDIF_ISSUE_EMAIL: '1',
      RESEND_API_KEY: 're_test',
      RDIF_RESEND_FROM: 'firmas@example.org',
      RDIF_ACCESS_HOST: 'rdi.example.org',
    }
    assert.equal(mailSettings({ ...process.env, RDIF_MODE: 'demo' }), undefined)
    assert.equal(mailSettings({ ...process.env, RDIF_SIGNATURE_EMAIL: '0' }), undefined)
    globalThis.fetch = async (url, init) => {
      const headers = new Headers(init?.headers)
      if (url !== 'https://api.resend.com/emails' || headers.get('authorization') !== 'Bearer re_test')
        return new Response(null, { status: 403 })
      sent.push({ key: headers.get('idempotency-key'), body: JSON.parse(String(init?.body)) })
      return sent.length === 1 || sent.length === 4
        ? new Response(null, { status: 429 })
        : Response.json({ id: crypto.randomUUID() })
    }
    const siteId = crypto.randomUUID()
    const actor = (id: string) => ({
      userId: id,
      siteId,
      account: { id, name: id, email: id + '@example.org' },
    })
    await localTransaction(async (q) => {
      await q("insert into rdif.sites(id,name) values($1,'Obra <A>'),('other','Otra')", [siteId])
      for (const [id, role] of Object.entries({
        campo: 'field',
        oficina: 'office',
        admin: 'admin',
        baja: 'office',
        otra: 'office',
      })) {
        await q('insert into rdif.accounts(id,email,name) values($1,$2,$1)', [id, actor(id).account.email])
        await q('insert into rdif.members(site_id,id,name,role,active) values($1,$2,$2,$3,$4)', [
          id === 'otra' ? 'other' : siteId,
          id,
          role,
          id !== 'baja',
        ])
      }
    })
    await localTransaction((q) => q("update rdif.members set name='Camilo <Díaz>' where id='campo'"))
    const until = async (condition: () => Promise<boolean>) => {
      for (let i = 0; i < 100; i++) {
        if (await condition()) return
        await pause(20)
      }
      assert.fail('La cola de avisos no alcanzó el estado esperado')
    }
    const jobs = () =>
      localTransaction((q) => q<{ attempts: number }>('select attempts from rdif.signature_notices'))
    const draft = async (author = 'campo') => {
      const field = actor(author)
      const result = await execute(field, {
        ...field,
        action: 'split',
        requestId: crypto.randomUUID(),
        text: 'Consulta privada del muro.',
      })
      const id = result.ids![0]
      const created = await execute(field, { ...field, action: 'create', id })
      const r = created.rdis.find((r) => r.issueId === id)!
      return (
        await execute(field, {
          ...field,
          action: 'save',
          id: r.id,
          version: r.version,
          state: r.state,
          content: {
            ...r.content,
            sources: [],
            subject: 'Altura <B> & A\tNorte',
            question: '¿Qué material usar?',
          },
        })
      ).rdis.find((a) => a.id === r.id)!
    }
    const sign = async (id: string, r: Rdi) =>
      (
        await execute(actor(id), {
          action: 'sign',
          userId: id,
          siteId,
          id: r.id,
          state: r.state,
          version: r.version,
        })
      ).rdis.find((a) => a.id === r.id)!
    const saved = await draft()
    await assert.rejects(sign('admin', saved))
    assert.deepEqual(await jobs(), [])
    const signed = await sign('campo', saved)
    await sign('campo', saved)
    await until(async () => sent.length === 1 && (await jobs())[0]?.attempts === 1)
    await localTransaction(async (q) => {
      await q("update rdif.members set name='Otro nombre' where id='campo'")
      await q('update rdif.signature_notices set available_at=now()')
    })
    signatureMailer()?.wake()
    await until(async () => !(await jobs()).length)
    const correct = (r: Rdi, subject: string) =>
      execute(actor('oficina'), {
        action: 'save',
        userId: 'oficina',
        siteId,
        id: r.id,
        version: r.version,
        state: r.state,
        content: { ...r.content, sources: [], subject },
      })
    await assert.rejects(correct(saved, 'Prematuro'), /versión/)
    const revised = (await correct(signed, 'Altura definitiva <B> & A Norte')).rdis[0]
    assert.equal(revised.state, 'office')
    assert.equal(revised.version, signed.version + 1)
    assert.deepEqual(revised.author, signed.author)
    assert.deepEqual(revised.versions[signed.version - 1], signed.content)
    assert.deepEqual(revised.signatures, signed.signatures)
    assert.equal(revised.events.at(-1)?.by.id, 'oficina')
    assert.equal(revised.events.at(-1)?.action, 'Edición')
    assert.equal((await correct(revised, revised.content.subject)).rdis[0].version, revised.version)
    await assert.rejects(correct(signed, 'Edición simultánea'), /versión/)
    await assert.rejects(sign('oficina', signed), /versión/)
    await assert.rejects(sign('admin', revised), /permiso/)
    assert.deepEqual(await jobs(), [])
    assert.equal(sent.length, 2)
    const reviewed = await sign('oficina', revised)
    assert.equal(reviewed.state, 'admin')
    await assert.rejects(correct(reviewed, 'Fuera de etapa'), /permiso/)
    await until(async () => !(await jobs()).length)
    const approved = await sign('admin', reviewed)
    assert.equal(approved.state, 'approved')
    assert.deepEqual(
      approved.signatures.map((s) => [s.by.id, s.version]),
      [
        ['campo', signed.version],
        ['oficina', revised.version],
        ['admin', revised.version],
      ],
    )
    assert.deepEqual(
      sent.map((m) => m.body.to),
      [['oficina@example.org'], ['oficina@example.org'], ['admin@example.org']],
    )
    assert.ok(sent[0].key)
    assert.equal(sent[0].key, sent[1].key)
    assert.notEqual(sent[0].key, sent[2].key)
    assert.ok(sent[2].body.html.includes('Obra &lt;A&gt;'))
    assert.deepEqual(sent[0].body, sent[1].body)
    for (const [message, step] of [
      [sent[1].body, 'office'],
      [sent[2].body, 'admin'],
    ] as const) {
      const title = step === 'office' ? 'Altura' : 'Altura definitiva'
      const version = step === 'office' ? signed.version : revised.version
      assert.equal(message.subject, 'RDI Facil · Firma pendiente · ' + title + ' <B> & A Norte')
      assert.ok(message.html.includes(title + ' &lt;B&gt; &amp; A Norte'))
      assert.ok(message.html.includes('Abrir borrador'))
      const ordinal = (step === 'office' ? signed : reviewed).events.length - 1
      const url = `https://rdi.example.org/?tareas=${siteId}&rdi=${saved.id}&v=${version}&etapa=${step}&evento=${ordinal}`
      assert.ok(message.text.includes(url))
      assert.ok(message.html.includes('href="' + url.replaceAll('&', '&amp;') + '"'))
    }
    assert.ok(sent[1].body.html.includes('Camilo &lt;Díaz&gt; · Terreno'))
    assert.ok(sent[2].body.text.includes('Firmado por · oficina · Oficina Técnica'))
    assert.doesNotMatch(sent[2].body.html, /Camilo|Otro nombre/)
    assert.doesNotMatch(JSON.stringify(sent), /privada|muro|re_test/i)
    assert.deepEqual(await jobs(), [])
    assert.ok(sent.every((m) => !m.body.attachments))
    assert.equal(fitsEmail(29_000_000), true)
    assert.equal(fitsEmail(30_000_000), false)

    const admin = actor('admin')
    const issue = () =>
      execute(admin, {
        ...admin,
        action: 'issue',
        emission: { priority: 'Alta', required: '2027-02-20' },
        id: approved.id,
        version: approved.version,
        state: 'approved',
      })
    await download(admin, 'preview', approved.id)
    assert.equal(sent.length, 3)
    assert.deepEqual(await jobs(), [])
    await localTransaction((q) => q('alter table rdif.files add constraint outage check (false) not valid'))
    await assert.rejects(issue(), /PDF/)
    assert.deepEqual(await jobs(), [])
    await localTransaction((q) => q('alter table rdif.files drop constraint outage'))
    const first = await issue()
    const issued = first.rdis.find((r) => r.id === approved.id)!
    assert.equal(first.issueEmail, true)
    assert.equal(issued.state, 'issued')
    assert.equal(issued.folio, 'RDI-001')
    // A retry must deliver the same immutable bytes, even after another export request.
    await until(async () => sent.length === 4 && (await jobs())[0]?.attempts === 1)
    await issue()
    const pdf = await download(admin, 'rdi', issued.id)
    await localTransaction((q) => q('update rdif.signature_notices set available_at=now()'))
    signatureMailer()?.wake()
    await until(async () => !(await jobs()).length)
    assert.equal(sent.length, 5)
    assert.deepEqual(sent[3], sent[4])
    assert.match(sent[4].key!, /^issue\//)
    const message = sent[4].body
    assert.deepEqual(message.to, ['admin@example.org'])
    assert.equal(message.subject, 'RDI Facil · RDI-001 emitida · Altura definitiva <B> & A Norte')
    assert.ok(message.html.includes('Altura definitiva &lt;B&gt; &amp; A Norte'))
    assert.ok(message.html.includes('Obra &lt;A&gt;'))
    assert.doesNotMatch(message.text, /Firma pendiente|Abrir borrador|privada/)
    assert.equal(message.attachments?.length, 1)
    const attachment = message.attachments![0]
    assert.equal(attachment.filename, 'RDI-001.pdf')
    assert.equal(attachment.content_type, 'application/pdf')
    assert.deepEqual(Buffer.from(attachment.content, 'base64'), Buffer.from(pdf.bytes))
    await download(admin, 'preview', issued.id)
    await download(admin, 'rdi', issued.id)
    await issue()
    assert.deepEqual(await jobs(), [])
    assert.equal(sent.length, 5)
    await checkInspector(admin, issued.issueId)
    // Both referral paths, personal returns, and the administration-origin
    // route back to Office must use the same durable queue.
    const ref = (r: Rdi) => ({ id: r.id, version: r.version, state: r.state })
    const forward = async (r: Rdi) =>
      (await execute(admin, { ...admin, ...ref(r), action: 'forward' })).rdis.find((x) => x.id === r.id)!
    const sendBack = async (id: string, r: Rdi) =>
      (
        await execute(actor(id), {
          ...actor(id),
          ...ref(r),
          action: 'return',
          reason: 'Motivo privado de devolución.',
        })
      ).rdis.find((x) => x.id === r.id)!
    let checked = sent.length
    const expectTask = async (r: Rdi, to: string, title: string, by: string) => {
      await until(async () => !(await jobs()).length)
      assert.equal(sent.length, ++checked)
      const { body, key } = sent.at(-1)!
      assert.match(key!, /^task\//)
      assert.deepEqual(body.to, [to + '@example.org'])
      assert.ok(body.subject.startsWith('RDI Facil · ' + title + ' · '))
      assert.ok(body.text.includes(by))
      assert.ok(
        body.text.includes(
          '&rdi=' + r.id + '&v=' + r.version + '&etapa=' + r.state + '&evento=' + (r.events.length - 1),
        ),
      )
      assert.ok(body.html.includes('Abrir borrador'))
      assert.doesNotMatch(
        JSON.stringify(body),
        /Motivo privado|Consulta privada|Firma pendiente|Firmado por|re_test/i,
      )
      assert.ok(!body.attachments)
    }
    const referral = 'RDI derivada a Oficina Técnica'
    const returned = 'RDI devuelta para corrección'
    const byAdmin = 'admin · Administración de obra'
    const byOffice = 'oficina · Oficina Técnica'
    const split = await execute(admin, {
      ...admin,
      action: 'split',
      requestId: crypto.randomUUID(),
      text: 'Consulta privada del muro.',
    })
    const create = { ...admin, action: 'create', id: split.ids![0], forward: true } as const
    const result = await execute(admin, create)
    const direct = result.rdis.find((r) => r.id === result.focus)!
    await execute(admin, create)
    await expectTask(direct, 'oficina', referral, 'Derivada por · ' + byAdmin)
    const toAdmin = await sendBack('oficina', direct)
    await expectTask(toAdmin, 'admin', returned, 'Devuelta por · ' + byOffice)
    await assert.rejects(forward(toAdmin), /corrección/)
    const existing = await forward(await draft('admin'))
    await expectTask(existing, 'oficina', referral, 'Derivada por · ' + byAdmin)
    assert.ok(sent.at(-1)!.body.html.includes('Altura &lt;B&gt; &amp; A Norte'))
    const toReview = await sign('oficina', existing)
    await until(async () => !(await jobs()).length)
    assert.equal(sent.length, ++checked)
    const toOffice = await sendBack('admin', toReview)
    assert.equal(toOffice.version, existing.version)
    await expectTask(toOffice, 'oficina', returned, 'Devuelta por · ' + byAdmin)
    // A delayed referral no longer applies even though state and version match again.
    await localTransaction((q) =>
      q(
        `insert into rdif.signature_notices(id,site_id,rdi_id,ordinal,recipient,target)
      values ('late',$1,$2,$3,'oficina','office')`,
        [siteId, existing.id, existing.events.length - 1],
      ),
    )
    signatureMailer()?.wake()
    await until(async () => !(await jobs()).length)
    assert.equal(sent.length, checked)
    const fieldDraft = await sign('campo', await draft())
    await until(async () => !(await jobs()).length)
    assert.equal(sent.length, ++checked)
    await expectTask(await sendBack('oficina', fieldDraft), 'campo', returned, 'Devuelta por · ' + byOffice)
    const officeDraft = await sign('oficina', await draft('oficina'))
    await until(async () => !(await jobs()).length)
    assert.equal(sent.length, ++checked)
    await expectTask(await sendBack('admin', officeDraft), 'oficina', returned, 'Devuelta por · ' + byAdmin)
    // Stop automatic delivery to simulate a restart with a pending notice.
    signatureMailer()?.stop()
    await closeLocal()
    process.env.RDIF_SIGNATURE_EMAIL = '0'
    await localTransaction((q) => q("update rdif.members set active=false where id='oficina'"))
    const { drainNotices } = await import('../server/signature-notices')
    await localTransaction((q) =>
      q(`insert into rdif.signature_notices(id,site_id,rdi_id,ordinal,recipient,target)
      select 'stale',site_id,rdi_id,ordinal,'oficina','office' from rdif.events where member_id='campo' limit 1`),
    )
    await localTransaction(async (q) => {
      await q("update rdif.members set active=false where id='admin'")
      await q(`insert into rdif.signature_notices(id,site_id,rdi_id,ordinal,recipient,target)
        select 'revoked',site_id,rdi_id,ordinal,'admin','admin' from rdif.events where snapshot->>'action'='Emisión'`)
    })
    await drainNotices(localTransaction, async () => {
      throw Error('Aviso obsoleto')
    })
    assert.deepEqual(await jobs(), [])
  } finally {
    await closeLocal()
    globalThis.fetch = original
    process.env = previous
    await rm(folder, { recursive: true, force: true })
  }
}
