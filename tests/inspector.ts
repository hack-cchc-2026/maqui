import assert from 'node:assert/strict'
import type { Session } from '../server/db'
import { localTransaction } from '../server/db'
import { inspection, inspectData } from '../server/inspector'
import { pageSize } from '../lib/inspector'

export async function checkInspector(admin: Session, issueId: string) {
  const { siteId } = admin
  const query = (table: string, options: object = {}) => inspection.parse({ siteId, table, ...options })
  // Being an active administrator, or claiming owner capabilities, is insufficient.
  await assert.rejects(
    inspectData(
      { ...admin, account: { ...admin.account!, canCreate: true, canInspect: true } },
      query('members'),
    ),
    { status: 403 },
  )
  const finding = {
    sources: [{ kind: 'used', docId: 'sample', code: 'ARQ', page: 2, rev: '0', value: '200 mm' }],
    actions: ['Revisión de prueba'],
    outcome: 'new',
    summary: 'Ancho verificado',
    usage: {
      total: 120,
      input: 100,
      output: 20,
      complete: true,
      calls: [
        { stage: 'research', effort: 'high', status: 200, total: 70 },
        { stage: 'verification', effort: 'medium', status: 200, total: 50 },
      ],
    },
    timing: { totalMs: 3111 },
  }
  await localTransaction(async (q) => {
    await q('insert into rdif.installation(owner_id) values ($1)', [admin.userId])
    await q('update rdif.issues set finding=$3::text::jsonb where site_id=$1 and id=$2', [
      siteId!,
      issueId,
      JSON.stringify(finding),
    ])
    await q(
      `insert into rdif.issues(site_id,id,author_id,request_id,ordinal,input_hash,topic,finding)
      select $1,'sample-'||n,$2,'example',n,'sample','{"subject":"Caso de ejemplo"}',
        case when n=1 then '{"usage":{"complete":false,"total":8,"calls":[]}}'::jsonb else '{}'::jsonb end
      from generate_series(1,$3::int) n`,
      [siteId!, admin.userId, pageSize],
    )
  })
  const rows = await inspectData(admin, query('usage', { sort: 3, descending: true }))
  assert.equal(rows.total, pageSize + 1)
  assert.equal(rows.rows.length, pageSize)
  assert.equal(rows.tokens, 128)
  assert.equal(rows.partial, pageSize)
  assert.equal(rows.rows[0].Total, 120)
  assert.equal(rows.rows[0].Llamadas, 2)
  assert.match(String(rows.rows[0]['Desglose por llamada']), /Verificación · medium/)
  const page = await inspectData(admin, query('usage', { sort: 3, descending: true, page: 1 }))
  assert.equal(page.rows.length, 1)
  assert.equal(page.rows[0].Total, null)
  const evidence = await inspectData(admin, query('evidence', { search: '200 mm' }))
  assert.equal(evidence.rows[0]['Código'], 'ARQ')
  assert.equal(evidence.rows[0]['Página'], 2)
  const issued = await inspectData(admin, query('rdis', { filter: 'Emitida' }))
  assert.equal(issued.rows[0].Folio, 'RDI-001')
  assert.ok(issued.bytes > 0)
  const members = await inspectData(admin, query('members'))
  assert.ok(!members.rows.some((row) => row.Correo === 'otra@example.org'))
}
