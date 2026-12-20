import { openingExample } from '../tests/examples.mts'
// Ensayo separado y limpio de reemplazo de planos, sin emitir una RDI del vano.
import { harness, controls } from './harness.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
const profile = process.argv[2] || 'offline'
if (!['luna', 'offline'].includes(profile)) throw Error('Usa una base de ensayo local')
const kit = await harness(profile, { fixtures: true })
let p
try {
  await kit.launch()
  p = await kit.page(profile === 'offline')
  const { click, profile: switchTo, field, sign, finish } = controls(p)
  const see = async (outcome) => {
    const result = p.locator('.findings .highlight,.findings [role=alert]').first()
    await result.waitFor({ timeout: 215000 })
    assert.match(await result.innerText(), outcome)
  }
  await field('Observación de terreno').fill(openingExample)
  await click('Investigar antecedentes')
  await see(/200 mm/)
  const actions = []
  p.on('request', (req) => {
    if (
      req.method() === 'POST' &&
      req.url() === kit.url + '/api/work' &&
      req.headers()['content-type']?.includes('application/json')
    )
      actions.push(req.postDataJSON().action)
  })
  const state = () => p.request.get(kit.url + '/api/work').then((res) => res.json())
  const shot = (name) => p.screenshot({ path: kit.out + '/crop-' + name + '.png' })
  const touch = await p.context().newCDPSession(p)
  const pointer = (type, point) =>
    touch.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] })
  const surface = p.getByRole('group', { name: 'Seleccionar región de la página' })
  const cropButton = p.getByRole('button', { name: 'Recortar zona', exact: true })
  const saveCrop = p.getByRole('button', { name: 'Guardar recorte', exact: true })
  const box = async () => {
    await surface.waitFor()
    const { x, y, width, height } = await surface.boundingBox()
    return (a, b) => ({ x: x + a * width, y: y + b * height })
  }
  const choose = async (cancel = false, left = 0.14) => {
    const at = await box()
    await pointer('touchStart', at(left, 0.21))
    await pointer('touchMove', at(0.42, 0.45))
    await pointer('touchMove', at(0.81, 0.75))
    await pointer(cancel ? 'touchCancel' : 'touchEnd')
  }
  async function verifySave() {
    await saveCrop.waitFor()
    const b = await saveCrop.boundingBox(),
      size = p.viewportSize()
    assert(
      b.height >= 44 && b.y >= 0 && b.x >= 0 && b.x + b.width <= size.width && b.y + b.height <= size.height,
    )
    assert(
      await p
        .locator('dialog')
        .evaluate((d) => d.scrollWidth <= d.clientWidth + 1 && d.scrollHeight <= d.clientHeight + 1),
    )
  }
  if (profile === 'offline') {
    await p.setViewportSize({ width: 360, height: 740 })
    await click('Comparar láminas')
    await cropButton.tap()
    const at = await box()
    await p.touchscreen.tap(...Object.values(at(0.2, 0.25)))
    await p.getByText(/Toca la esquina opuesta/).waitFor()
    await p.touchscreen.tap(...Object.values(at(0.74, 0.6)))
    await verifySave()
    await saveCrop.tap()
    await p.locator('dialog').waitFor({ state: 'hidden' })
    assert.deepEqual(actions, ['cropFinding'])
    const w = await state()
    const finding = w.issues.find((i) => i.finding?.sources.some((s) => s.manualRect))?.finding
    assert(finding?.sources.some((s) => s.docId === 'a-103-04' && s.manualRect))
    await kit.createOpeningDraft(p)
    const original = (await state()).rdis.find(
      (r) => r.issueId === w.issues.find((i) => i.finding === finding).id,
    )
    const current = async () => (await state()).rdis.find((r) => r.id === original.id)
    assert(original.content.sources[0].manualRect)
    await field('Asunto').fill('Prueba de edición pendiente')
    await click('Evidencias')
    await click('Comparar láminas')
    await click('Ocultar marcas')
    await cropButton.tap()
    await choose(true)
    assert.equal(await saveCrop.count(), 0)
    await choose()
    await verifySave()
    const selected = await surface.locator('[class*="selection"]').getAttribute('style')
    await choose(true)
    await verifySave()
    assert.equal(await surface.locator('[class*="selection"]').getAttribute('style'), selected)
    await shot('phone')
    await p.getByRole('button', { name: /^E-203 · Rev/ }).tap()
    await p.getByRole('button', { name: /^A-103 · Rev/ }).tap()
    await verifySave()
    await p.setViewportSize({ width: 740, height: 360 })
    await p.waitForFunction(() => matchMedia('(orientation: landscape)').matches)
    await p.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        ),
    )
    await verifySave()
    await shot('landscape')
    await p.setViewportSize({ width: 320, height: 568 })
    await verifySave()
    await shot('small')
    await p.getByRole('button', { name: 'Ampliar', exact: true }).tap()
    await verifySave()
    await saveCrop.tap()
    await p.locator('dialog').waitFor({ state: 'hidden' })
    const edited = await current()
    assert.equal(edited.version, original.version + 1)
    assert.equal(edited.content.subject, original.content.subject)
    assert.deepEqual(edited.content.sources[1], original.content.sources[1])
    const rect = edited.content.sources[0].manualRect
    assert(rect.every((n, i) => Math.abs(n - [0.14, 0.21, 0.67, 0.54][i]) < 0.015))
    assert.deepEqual(
      actions.filter((a) => a === 'analyze' || a.startsWith('crop')),
      ['cropFinding', 'cropDraft'],
    )
    await click('Borrador')
    assert.equal(await field('Asunto').inputValue(), 'Prueba de edición pendiente')
    await field('Asunto').fill(original.content.subject)
    await p.reload()
    await click(/^Mis tareas/)
    await p.locator('button.listrow').filter({ hasText: original.content.subject }).first().click()
    await click('Evidencias')
    const detail = p.getByRole('button', { name: /Ampliar recorte de A-103/ })
    await detail.scrollIntoViewIfNeeded()
    await detail.locator('canvas').waitFor()
    await p.waitForFunction(() =>
      [...document.querySelectorAll('button canvas')].some((c) => c.offsetHeight && c.width > 300),
    )
    await shot('saved')
    await detail.tap()
    await cropButton.tap()
    await p.getByRole('button', { name: 'Ajustar al ancho' }).tap()
    await choose(false, 0.19)
    await verifySave()
    // A dropped request must leave the selection intact and allow a retry.
    await p.route(kit.url + '/api/work', (route) => route.abort('failed'), { times: 1 })
    await saveCrop.tap()
    await p.locator('dialog [role="alert"]').filter({ hasText: 'Se perdió la conexión' }).waitFor()
    await verifySave()
    assert.equal((await current()).version, edited.version)
    await shot('retry')
    await saveCrop.tap()
    await p.locator('dialog').waitFor({ state: 'hidden' })
    const retried = await current()
    assert.equal(retried.version, edited.version + 1)
    assert(
      retried.content.sources[0].manualRect.every(
        (n, i) => Math.abs(n - [0.19, 0.21, 0.62, 0.54][i]) < 0.015,
      ),
    )
    const pdf = await p.request.get(kit.url + '/api/file?preview=' + original.id)
    assert.equal(pdf.status(), 200)
    const text = execFileSync('pdftotext', ['-', '-'], { input: await pdf.body(), encoding: 'utf8' })
    assert.match(text, /RECORTE DEL PLANO/)
    assert.deepEqual((await current()).content.sources[0].manualRect, retried.content.sources[0].manualRect)
    assert(!actions.includes('analyze'))
    await p.setViewportSize({ width: 1440, height: 900 })
    console.log('Recorte táctil, orientación, guardado, recarga y PDF sin otra investigación verificados.')
  } else {
    await click('Crear RDI')
    await click('Revisar borrador')
  }
  await field('Asunto').waitFor()
  await sign()
  await switchTo('Diego Muñoz')
  const subject = await field('Asunto').inputValue()
  await click('Documentación')
  await p.locator('.listrow').filter({ hasText: 'A-103' }).getByText('Nueva revisión').click()
  await p.locator('input[type=file]').setInputFiles('fixtures/A-103-05.pdf')
  assert.equal(await p.locator('dialog input[name=rev]').inputValue(), '05')
  assert.equal(await p.locator('dialog input[name=code]').isEditable(), false)
  await click('Guardar revisión')
  await p.locator('dialog').waitFor({ state: 'hidden' })
  await click(/^Mis tareas/)
  await p.locator('button.listrow').filter({ hasText: subject }).first().click()
  await p.getByText('Cambió una revisión utilizada').waitFor()
  assert(await p.getByRole('button', { name: 'Firmar RDI' }).isDisabled())
  await p.screenshot({ path: kit.out + '/12-alerta.png' })
  await click('Comparar revisiones')
  await p.locator('dialog canvas').last().waitFor()
  await click('Cerrar')
  await click('Volver a investigar')
  const refreshed = p.locator('.findings .highlight.clear, .findings [role=alert]').first()
  await refreshed.waitFor({ timeout: 215000 })
  if (await p.locator('.findings [role=alert]').isVisible()) {
    console.warn('El proveedor devolvió un error. Se prueba el botón Reintentar una sola vez.')
    await click('Reintentar')
    await p.locator('.findings [role=alert]').waitFor({ state: 'hidden' })
    await refreshed.waitFor({ timeout: 215000 })
  }
  assert(await p.locator('.findings .highlight.clear').isVisible(), 'Sin aclaración comprobable')
  assert((await p.locator('.findings .source.used').filter({ hasText: 'Rev. 05' }).count()) >= 1)
  await p.screenshot({ path: kit.out + '/13-actualizacion.png' })
  await click('Cerrar sin emitir')
  await field('Motivo').fill('Los planos vigentes indican la misma medida. Se cierra la consulta.')
  await p.locator('dialog').getByRole('button', { name: 'Cerrar sin emitir' }).click()
  await p.locator('dialog').waitFor({ state: 'hidden' })
  await p.locator('.pill.closed').waitFor()
  console.log('Aviso, bloqueo, equivalencia tras sustitución 04 → 05 y cierre verificados.')
  if (profile === 'offline') {
    const remove = p.getByRole('button', { name: 'Eliminar registro', exact: true })
    assert.equal(await remove.count(), 0)
    await switchTo('Valentina Rojas')
    await remove.click()
    const confirmation = p.getByRole('dialog', { name: 'Eliminar RDI cerrada' })
    await confirmation.waitFor()
    assert.match(await confirmation.innerText(), /A-103 · Rev. 05/)
    await p.keyboard.press('Escape')
    await confirmation.waitFor({ state: 'hidden' })
    await click('Documentación')
    await click('Editar o eliminar A-103 · Rev. 05')
    await click('Eliminar')
    await p.setViewportSize({ width: 360, height: 740 })
    await remove.click()
    await confirmation.waitFor()
    await shot('delete-closed')
    assert.equal(await confirmation.evaluate((d) => d.scrollWidth <= d.clientWidth), true)
    await confirmation.getByRole('button', { name: 'Eliminar registro definitivamente' }).click()
    await confirmation.waitFor({ state: 'hidden' })
    const select = p.getByRole('combobox', { name: /Revisión que quedará vigente/ })
    await select.waitFor()
    const retained = await state()
    assert.ok(retained.docs.some((d) => d.code === 'A-103' && d.rev === '05' && d.current))
    assert.ok(!retained.rdis.some((r) => r.state === 'closed'))
    await select.selectOption({ index: 1 })
    await click('Eliminar definitivamente')
    await p.locator('dialog').waitFor({ state: 'hidden' })
    const promoted = await state()
    assert.ok(promoted.docs.some((d) => d.code === 'A-103' && d.rev === '04' && d.current))
    assert.ok(!promoted.docs.some((d) => d.code === 'A-103' && d.rev === '05'))
    console.log(
      'Borrado administrativo de la ficha, conservación del PDF y restitución independiente de la revisión 04 verificados.',
    )
    await p.setViewportSize({ width: 1440, height: 900 })
    await switchTo('Diego Muñoz')
    await click('Nueva investigación')
    await field('Observación de terreno').fill(
      '¿Qué material de piso se especificó para el baño del depto. 304 en el piso 3 de la torre B?',
    )
    await click('Investigar antecedentes')
    await click('Crear RDI igualmente')
    await field('Asunto').fill('Piso del baño')
    await p.locator('textarea[name=question]').fill('¿Qué terminación corresponde al piso del baño?')
    assert.equal(await p.locator('.route .step').count(), 2)
    await sign()
    await switchTo('Valentina Rojas')
    await click('Devolver al autor')
    await field('Motivo').fill('Aclarar el alcance de la consulta.')
    await p.locator('dialog').getByRole('button', { name: 'Devolver al autor' }).click()
    await p.locator('dialog').waitFor({ state: 'hidden' })
    await switchTo('Diego Muñoz')
    await field('Asunto').fill('Confirmación de la terminación del piso de baño')
    await sign()
    await switchTo('Valentina Rojas')
    await sign()
    await p.setViewportSize({ width: 360, height: 740 })
    await finish()
    assert.equal(await p.locator('h1').innerText(), 'RDI-015')
    console.log('Ruta de oficina, devolución y dos firmas verificadas.')
  }
} catch (error) {
  if (p && !p.isClosed()) await p.screenshot({ path: kit.out + '/revision-error.png', fullPage: true })
  throw error
} finally {
  await kit.close()
}
