import { openingExample } from '../tests/examples.mts'
// Ensayo separado y limpio de reemplazo de planos, sin emitir una RDI del vano.
import { harness, controls } from './harness.mjs'
import assert from 'node:assert/strict'
const profile = process.argv[2] || 'offline'
if (!['luna', 'offline'].includes(profile)) throw Error('Usa una base de ensayo local')
const kit = await harness(profile, { fixtures: true })
let p
try {
  await kit.launch()
  p = await kit.page()
  const { click, profile: switchTo, field, sign, finish } = controls(p)
  const see = async (outcome) => {
    const result = p.locator('.findings .highlight,.findings [role=alert]').first()
    await result.waitFor({ timeout: 145000 })
    assert.match(await result.innerText(), outcome)
  }
  await field('Observación de terreno').fill(openingExample)
  await click('Investigar antecedentes')
  await see(/200 mm/)
  await click('Crear RDI')
  if (profile === 'luna') await click('Revisar borrador')
  await field('Asunto').waitFor()
  if (profile === 'offline') {
    await click('Comparar láminas')
    await click('Ocultar marcas')
    await click('Recortar zona')
    const selection = p.getByLabel('Seleccionar región de la página')
    const bounds = await selection.boundingBox()
    await p.mouse.move(bounds.x + bounds.width * 0.25, bounds.y + bounds.height * 0.34)
    await p.mouse.down()
    await p.mouse.move(bounds.x + bounds.width * 0.76, bounds.y + bounds.height * 0.5)
    await p.mouse.up()
    await click('Usar recorte')
    await p.locator('dialog').waitFor({ state: 'hidden' })
    await p
      .getByText(/Recorte humano · pág/)
      .first()
      .waitFor()
    await click('Revisar propuesta')
    await click('Aceptar propuesta')
    await p.locator('dialog').waitFor({ state: 'hidden' })
  }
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
  await refreshed.waitFor({ timeout: 145000 })
  if (await p.locator('.findings [role=alert]').isVisible()) {
    console.warn('El proveedor devolvió un error. Se prueba el botón Reintentar una sola vez.')
    await click('Reintentar')
    await p.locator('.findings [role=alert]').waitFor({ state: 'hidden' })
    await refreshed.waitFor({ timeout: 145000 })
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
    await click('Nueva investigación')
    await field('Observación de terreno').fill(
      '¿Qué material de piso se especificó para el baño del depto. 304 en el piso 3 de la torre B?',
    )
    await click('Investigar antecedentes')
    await click('Crear RDI igualmente')
    await click('Revisar propuesta')
    await click('Aceptar propuesta')
    await p.locator('dialog').waitFor({ state: 'hidden' })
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
