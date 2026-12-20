import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { closeLocal, createLocalSite, scoped, addDocument } from '../server/db'
import { execute } from '../server/service'
import { command } from '../server/input'
import { workspace } from '../server/repository'
import { availableReview } from '../server/verification-retry'

export async function checkVerificationRetry() {
  const dir = await mkdtemp(join(tmpdir(), 'rdif-retry-'))
  const env = process.env,
    transport = globalThis.fetch
  try {
    process.env = {
      ...env,
      RDIF_DATA_DIR: dir,
      RDIF_MODE: 'demo',
      RDIF_AI: 'openai',
      RDIF_TEST_FIXTURES: '0',
      OPENAI_API_KEY: 'test',
      OPENAI_BASE_URL: 'https://test.invalid/v1',
    }
    const session = await createLocalSite({ action: 'createSite', name: 'Ensayo' })
    async function insert(code: string, rev: string, plan: boolean) {
      const pdf = await PDFDocument.create()
      const page = pdf.addPage([600, 500])
      page.drawText('Plano AS 2 de 2. Descarga WC. Diametro de PVC.', { x: 70, y: 380, size: 14 })
      page.drawText(plan ? 'Desc. WC' : 'Descarga WC', { x: 180, y: 240, size: 14 })
      page.drawText(plan ? '40 mm' : '110 mm', { x: 180, y: 222, size: 14 })
      const bytes = await pdf.save()
      await scoped(session, true, (ctx) =>
        addDocument(
          ctx,
          {
            id: crypto.randomUUID(),
            code,
            rev,
            type: plan ? 'Plano' : 'Especificaciones técnicas',
            title: 'Descarga de WC',
            discipline: 'Sanitaria',
            current: true,
            pages: 1,
          },
          bytes,
        ),
      )
    }
    await insert('SAN-AS-02', '0', true)
    await insert('EETT', '0', false)
    const run = (action: string, fields: object) =>
      execute(session, command.parse({ ...session, action, ...fields }))
    const text =
      'En el plano AS 2 de 2 la descarga de WC figura con diámetro 40 mm. Confirmar el diámetro de PVC.'
    const id = (await run('split', { text, requestId: crypto.randomUUID() })).ids![0]
    let research = 0,
      reviews = 0,
      original = '',
      fail = true,
      veto = false
    globalThis.fetch = async (_, init) => {
      const body = JSON.parse(String(init?.body))
      const headers = new Headers(init?.headers)
      const response = (output: object) =>
        Response.json({
          object: 'response',
          id: 'resp_' + crypto.randomUUID(),
          status: 'completed',
          usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 },
          output: [output],
        })
      if (body.text?.format?.name === 'revision_documental') {
        reviews++
        assert.equal(headers.get('x-stainless-timeout'), '75')
        assert.equal(body.reasoning.effort, 'high')
        const parts = body.input[0].content
        assert.ok(parts.filter((x: { type: string }) => x.type === 'input_image').length >= 2)
        assert.match(parts.at(-1).text, /diametro/)
        if (fail) {
          original = JSON.stringify(parts)
          throw new DOMException('timeout', 'AbortError')
        }
        assert.equal(JSON.stringify(parts), original)
        const verdict = {
          readings: [1, 2].map((source) => ({
            source,
            observed: source === 1 ? 'Descarga rotulada WC 40 mm' : 'Descarga WC 110 mm',
            supported: true,
            objection: null,
          })),
          evidence: 'conflict',
          resolution: 'needs_definition',
          requestRequired: true,
          coversScope: true,
          faithful: !veto,
          candidates: [],
          soundCalculation: true,
          reason: veto ? 'La propuesta no distingue el artefacto del rótulo.' : '',
          details: [{ source: 1, legible: true, obstacle: '' }],
        }
        return response({
          type: 'message',
          role: 'assistant',
          content: [{ type: 'output_text', text: JSON.stringify(verdict) }],
        })
      }
      research++
      const call = (name: string, args: object) =>
        response({
          type: 'function_call',
          call_id: crypto.randomUUID(),
          status: 'completed',
          name,
          arguments: JSON.stringify(args),
        })
      const output = body.input.at(-1).output
      if (!output)
        return call('abrir_par', {
          first: { document: 'SAN-AS-02', page: 1 },
          second: { document: 'EETT', page: 1 },
        })
      assert.ok(Array.isArray(output), String(output).slice(0, 200))
      const keys = output
        .filter((x) => x.text?.startsWith('{"pageKey"'))
        .map((x) => JSON.parse(x.text).pageKey)
      return call('preparar_borrador', {
        outcome: 'new',
        subject: 'Diámetro de la descarga de WC',
        summary:
          'Se observó una descarga rotulada WC de 40 mm en SAN-AS-02. Las EETT indican 110 mm para la descarga de WC.',
        question: '¿Qué diámetro corresponde a la descarga de WC, 40 mm según SAN-AS-02 o 110 mm según EETT?',
        pending: '',
        match: null,
        comparison: null,
        sources: keys.map((page: string, i: number) => ({
          page,
          kind: 'used',
          value: i ? '110 mm' : '40 mm',
          note: i ? 'Las EETT indican 110 mm para WC.' : 'El plano rotula Desc. WC de 40 mm.',
          criterion: 'Diámetro',
        })),
      })
    }
    const start = () => run('analyze', { id, attemptId: crypto.randomUUID() })
    const retry = (attempt: string) =>
      run('analyze', { id, attemptId: crypto.randomUUID(), retryVerification: attempt })
    const first = await start()
    const issue = first.issues[0],
      held = issue.finding!
    assert.equal(held.outcome, 'review')
    assert.match(held.pending, /75 segundos/)
    assert.ok(held.actions.some((a) => a.includes('al preparar la propuesta · diametro')))
    assert.equal(held.question, '')
    assert.ok(held.sources.every((s) => s.kind === 'consulted' && !s.attached))
    assert.ok(held.retryUntil)
    assert.equal(availableReview('other', first.user, issue, first.docs), undefined)
    assert.equal(availableReview(first.site.id, { ...first.user, id: 'other' }, issue, first.docs), undefined)
    assert.equal(
      availableReview(first.site.id, first.user, { ...issue, text: 'Otro elemento' }, first.docs),
      undefined,
    )
    assert.equal(research, 2)
    assert.equal(reviews, 1)
    fail = false
    const resumed = (await retry(held.attemptId!)).issues[0].finding!
    assert.equal(resumed.verified, true)
    assert.equal(resumed.outcome, 'new')
    assert.equal(resumed.retryUntil, undefined)
    assert.equal(resumed.usage?.calls.length, 4)
    assert.equal(resumed.usage?.total, 360)
    assert.equal(resumed.usage?.complete, false)
    assert.equal(resumed.timing?.stages.find((s) => s.name === 'Segunda lectura')?.count, 2)
    await assert.rejects(retry(held.attemptId!), /cambió/)
    assert.equal(research, 2)
    assert.equal(reviews, 2)
    fail = true
    const second = (await start()).issues[0].finding!
    fail = false
    veto = true
    const blocked = (await retry(second.attemptId!)).issues[0].finding!
    assert.equal(blocked.outcome, 'review')
    assert.equal(blocked.verified, undefined)
    assert.equal(blocked.retryUntil, undefined)
    assert.equal(blocked.question, '')
    fail = true
    const last = (await start()).issues[0].finding!
    await insert('SAN-AS-02', '1', true)
    const fresh = await scoped(session, false, workspace)
    assert.equal(fresh.issues[0].finding?.retryUntil, undefined)
    await assert.rejects(retry(last.attemptId!), /cambiaron/)
    assert.equal(reviews, 5)
  } finally {
    globalThis.fetch = transport
    await closeLocal()
    process.env = env
    await rm(dir, { recursive: true, force: true })
  }
}
