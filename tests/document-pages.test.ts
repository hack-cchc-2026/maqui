import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { PDFDocument } from 'pdf-lib'
import { MAX_DOCUMENT_PAGES } from '../lib/document-limits'
import { command } from '../server/input'
import { inspectPdf } from '../server/pdf'

test('El lector y los recortes admiten la última página y rechazan superar el límite', async () => {
  const pdf = await PDFDocument.create()
  for (let n = 1; n <= MAX_DOCUMENT_PAGES; n++) pdf.addPage([300, 300])
  pdf.getPages().at(-1)!.drawText('Ultima pagina', { x: 10, y: 120 })
  const view = await inspectPdf(await pdf.save(), MAX_DOCUMENT_PAGES)
  assert.equal(view.pages, MAX_DOCUMENT_PAGES)
  assert.match(view.text, /Ultima pagina/)
  pdf.addPage()
  await assert.rejects(inspectPdf(await pdf.save(), 1), /límite/)
  const crop = (page: number) =>
    command.safeParse({
      action: 'analyze',
      siteId: 'x',
      userId: 'test',
      id: 'caso',
      crop: { page, docId: 'doc', rect: [0, 0, 1, 1] },
    }).success
  assert.equal(crop(107), true)
  assert.equal(crop(MAX_DOCUMENT_PAGES), true)
  assert.equal(crop(MAX_DOCUMENT_PAGES + 1), false)
})

test('Migrar una obra existente conserva la revisión previa y permite hasta 500 páginas', async () => {
  const [db, schema, upgrade] = await Promise.all([
    PGlite.create(),
    readFile('migrations/001_core.sql', 'utf8'),
    readFile('migrations/005_document_pages.sql', 'utf8'),
  ])
  try {
    await db.exec(schema)
    await db.exec(`insert into rdif.sites(id,name) values('sitio','Obra');
      insert into rdif.files(site_id,id,bytes,sha256) values('sitio','doc','abc','hash');
      insert into rdif.documents values('sitio','ET');
      insert into rdif.revisions values('sitio','doc','ET','A','Título','Otro','General',100,true);`)
    const set = (pages: number) => db.query('update rdif.revisions set pages=$1', [pages])
    await assert.rejects(set(107), /revisions_pages_check/)
    await db.exec(upgrade)
    await db.exec(upgrade)
    assert.deepEqual((await db.query('select pages,rev from rdif.revisions')).rows, [
      { pages: 100, rev: 'A' },
    ])
    await set(MAX_DOCUMENT_PAGES)
    for (const n of [0, MAX_DOCUMENT_PAGES + 1]) await assert.rejects(set(n), /revisions_pages_500_check/)
  } finally {
    await db.close()
  }
})
