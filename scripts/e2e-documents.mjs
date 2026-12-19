import assert from 'node:assert/strict'
import { controls, harness } from './harness.mjs'
const kit = await harness('offline', { fixtures: true })
try {
  await kit.launch()
  const p = await kit.page()
  const { click } = controls(p)
  await click('Documentación')
  const rows = p.locator('.listrow')
  await rows.first().waitFor()
  await click('Nombre')
  assert.equal(await p.locator('th[aria-sort]').getAttribute('aria-sort'), 'ascending')
  await click('Nombre')
  assert.equal(await p.locator('th[aria-sort]').getAttribute('aria-sort'), 'descending')
  await click('Código')
  await click(/^Arquitectura\s*\d/)
  assert.match((await rows.first().textContent()) || '', /Arquitectura/)
  await p.getByRole('searchbox').fill('A-103')
  assert.equal(await rows.count(), 1)
  await rows.first().getByRole('checkbox').check()
  await click('Filtros')
  await p.getByLabel('Estado de revisión').selectOption('old')
  await rows.first().getByText('Anterior').waitFor()
  await rows.first().getByRole('checkbox').check()
  await click('Comparar (2/2)')
  await p.locator('dialog canvas').nth(1).waitFor()
  await click('Cerrar')
  await click('Limpiar filtros')
  await click('Vista de miniaturas')
  await p.waitForFunction(() => document.querySelector('canvas')?.height > 150)
  assert(
    await rows.first().evaluate((row) => row.clientHeight >= 250 && row.scrollHeight <= row.clientHeight + 1),
  )
  const [download] = await Promise.all([
    p.waitForEvent('download'),
    rows
      .first()
      .getByRole('link', { name: /Descargar/ })
      .click(),
  ])
  assert.match(download.suggestedFilename(), /\.pdf$/)
  assert.equal(await download.failure(), null)
  await p.setViewportSize({ width: 390, height: 844 })
  for (const mode of ['Vista de lista', 'Vista de miniaturas']) {
    await click(mode)
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  console.log('Carpetas, búsqueda, comparación histórica, descarga y vistas móviles verificadas.')
} finally {
  await kit.close()
}
