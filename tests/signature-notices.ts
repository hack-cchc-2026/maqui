import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as pause } from 'node:timers/promises'
import type { Rdi } from '../lib/types'
import { localTransaction, closeLocal, signatureMailer } from '../server/db'
import { execute } from '../server/service'
import { mailSettings } from '../server/signature-email'

export async function checkNotices() {
  const folder = await mkdtemp(join(tmpdir(), 'rdif-firmas-'))
  const previous = process.env
  const original = globalThis.fetch
  const sent: { key: string | null; body: { to: string[]; html: string; text: string; subject: string } }[] =
    []
  try {
    process.env = {
      ...previous,
      RDIF_MODE: 'account',
      RDIF_DATA_DIR: folder,
      RDIF_TEST_NAME: '',
      RDIF_SIGNATURE_EMAIL: '1',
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
      return sent.length === 1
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
    const draft = async () => {
      const field = actor('campo')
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
      const url = `https://rdi.example.org/?tareas=${siteId}&rdi=${saved.id}&v=${version}&etapa=${step}`
      assert.ok(message.text.includes(url))
      assert.ok(message.html.includes('href="' + url.replaceAll('&', '&amp;') + '"'))
    }
    assert.ok(sent[1].body.html.includes('Camilo &lt;Díaz&gt; · Terreno'))
    assert.ok(sent[2].body.text.includes('Firmado por · oficina · Oficina Técnica'))
    assert.doesNotMatch(sent[2].body.html, /Camilo|Otro nombre/)
    assert.doesNotMatch(JSON.stringify(sent), /privada|muro|re_test/i)
    assert.deepEqual(await jobs(), [])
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
