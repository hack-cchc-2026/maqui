import { openingExample, multipleExample } from '../tests/examples.mts'
import { harness, controls } from './harness.mjs'
import { writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'

const profile = process.argv[2]
const offline = profile === 'offline'
const cloud = profile === 'cloud'
const kit = await harness(profile, { fixtures: true })
const path = (key) => kit.out + '/' + key + '.png'
const elapsed = {}
let p
let ui
async function capture(key, fullPage = true) {
  await p.evaluate(() => document.fonts.ready)
  await p.screenshot({ path: path(key), fullPage })
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'Hay desbordamiento horizontal',
  )
}
async function enter(role) {
  p = await kit.page()
  ui = controls(p)
  if (cloud) {
    await ui.field('Correo').fill(process.env['RDIF_E2E_' + role + '_EMAIL'])
    await ui.field('Contraseña').fill(process.env['RDIF_E2E_' + role + '_PASSWORD'])
    await ui.click('Iniciar sesión')
  }
  await p.locator('header').waitFor()
}
async function handoff(role) {
  if (!cloud) return ui.profile(role === 'ADMIN' ? 'Valentina Rojas' : 'Diego Muñoz')
  await enter(role)
  await ui.click(/^Mis tareas/)
  await p.locator('.listrow').filter({ hasText: 'Coordinación de vano V-01' }).first().click()
}
async function waitAnalysis() {
  const answer = p.locator('.findings .highlight,.findings [role=alert]').first()
  await answer.waitFor({ timeout: 215000 })
  assert.equal(await p.locator('.findings [role=alert]').count(), 0, await answer.innerText())
}
async function canvas() {
  await p.locator('dialog canvas').first().waitFor()
  await p.waitForFunction(() =>
    [...document.querySelectorAll('dialog canvas')].every(
      (el) => el.width > 800 && el.getContext('2d').getImageData(42, 42, 1, 1).data[3] === 255,
    ),
  )
}
async function main() {
  await kit.launch()
  await enter('FIELD')
  assert.equal(
    await p
      .locator('header')
      .getByText(/Luna|IA simulada|Sin IA/)
      .count(),
    0,
  )
  await capture('01-inicio', false)
  await ui.field('Observación de terreno').fill(openingExample)
  const at = Date.now()
  assert.deepEqual(await p.locator('.observation-actions button').allTextContents(), [
    'Investigar antecedentes',
  ])
  await ui.click('Investigar antecedentes')
  await waitAnalysis()
  elapsed.analysisMs = Date.now() - at
  assert.equal(await ui.field('Asunto').count(), 0)
  if (offline) await kit.createOpeningDraft(p)
  else {
    await ui.click('Crear RDI')
    await ui.click('Revisar borrador')
  }
  const subject = ui.field('Asunto')
  await subject.waitFor()
  elapsed.editorMs = Date.now() - at
  await subject.fill('Coordinación de vano V-01')
  if (!cloud) {
    await p.getByText('Datos de emisión', { exact: true }).click()
    await ui.field('ID del proyecto').fill('PROY-123')
    for (const label of [
      'Nombre del contrato',
      'N.º de contrato',
      'Elemento',
      'Ubicación',
      'Observación del profesional',
    ])
      assert.equal(await p.getByLabel(label, { exact: true }).count(), 0)
    await p.getByRole('combobox', { name: 'Prioridad', exact: true }).selectOption('Alta')
    await ui.field('Fecha requerida de respuesta').fill('2027-02-15')
    await p.getByText('A.5 y A.6 · Adjuntos e incidencia', { exact: true }).click()
    await ui.field('Plazo').check()
    await ui.field('Detalle de incidencia').fill('Reprogramar el pedido')
    await capture('02-formulario')
  }
  console.log('Editor y resultado', elapsed)
  assert.equal(await subject.inputValue(), 'Coordinación de vano V-01')
  await ui.see(/200 mm/)
  await capture('02-borrador')
  await ui.click('Comparar láminas')
  await canvas()
  assert.equal(await p.locator('dialog canvas').count(), 2)
  await capture('03-planos', false)
  await ui.click('Acercar')
  await ui.click('Ajustar al ancho')
  await ui.click('Cerrar')
  await p.locator('.source.discarded').filter({ hasText: 'A-107' }).first().click()
  await canvas()
  await capture('04-descarte', false)
  await ui.click('Cerrar')
  assert.equal(await p.locator('.findings > button.primary').count(), 0)
  elapsed.reviewedMs = Date.now() - at
  assert.equal(await subject.inputValue(), 'Coordinación de vano V-01')
  await ui.sign()
  await handoff('OFFICE')
  if (offline) {
    assert.equal(await subject.isEditable(), false)
    await ui.click('Editar')
    assert.equal(await subject.isEditable(), true)
    await subject.fill('Coordinación del ancho libre del vano V-01')
    await ui.click('Guardar cambios')
    await ui.see('Cambios guardados')
    await ui.click('Versiones')
    await p.locator('dialog del').filter({ hasText: 'Coordinación de vano V-01' }).waitFor()
    await ui.click('Cerrar')
  }
  await ui.sign()
  await handoff('ADMIN')
  await ui.click('Editar')
  await ui.field('Asunto').fill('Definición del ancho libre del vano V-01')
  await ui.click('Guardar cambios')
  await p.getByText('Versión guardada', { exact: false }).waitFor()
  await ui.click('Versiones')
  await p.locator('dialog del').filter({ hasText: 'Coordinación' }).first().waitFor()
  await capture('05-versiones', false)
  await ui.click('Cerrar')
  await ui.btn('Devolver al autor').waitFor()
  await ui.btn('Cerrar sin emitir').waitFor()
  await ui.sign()
  await capture('06-firmas')
  await ui.finish()
  const folio = await p.locator('h1').innerText()
  if (!cloud) assert.equal(folio, 'RDI-015')
  elapsed.issuedMs = Date.now() - at
  const link = await p.getByRole('link', { name: 'Descargar PDF' }).getAttribute('href')
  const pdf = await p.request.get(kit.url + link)
  assert.equal(pdf.status(), 200)
  const bytes = await pdf.body()
  assert.deepEqual(bytes, await (await p.request.get(kit.url + link)).body())
  const file = kit.out + '/emision.pdf'
  writeFileSync(file, bytes)
  const text = execFileSync('pdftotext', [file, '-'], { encoding: 'utf8' })
  for (const token of [folio, 'Definición', 'A-103', 'E-203', '200 mm', 'Camila', 'Diego', 'Valentina'])
    assert(text.includes(token), 'Falta ' + token)
  assert.match(text.replace(/\s+/g, ' '), /Nombre Valentina Rojas/)
  assert.match(text, /20-02-2027/)
  const proof = await p.request.get(kit.url + '/api/work').then((r) => r.json())
  const issued = proof.rdis.find((d) => d.folio === folio)
  assert.deepEqual(
    issued.signatures.map((s) => s.version),
    offline ? [3, 4, 5] : [2, 2, 3],
  )
  assert(!issued.content.sources.some((s) => s.code === 'A-107'))
  if (!cloud) {
    assert.equal(issued.content.form.priority, 'Alta')
    assert.match(text, /PROY-123/)
    assert.doesNotMatch(text, /Ver anexo|ANTECEDENTES COMPLEMENTARIOS/)
    assert(!text.replace(/\s+/g, ' ').includes(openingExample.replace(/\s+/g, ' ')))
    assert.match(text, /Reprogramar el pedido/)
    await ui.click('Registrar respuesta')
    const modal = p.locator('dialog')
    await modal.getByLabel('Respuesta recibida *').fill('Respuesta de ensayo para comprobar el seguimiento.')
    await modal.getByLabel('Nombre de quien responde *').fill('Proyectista de ensayo')
    await modal.getByLabel('Fecha de respuesta *').fill('2027-02-14')
    await modal.getByRole('combobox', { name: 'Evaluación', exact: true }).selectOption('Cumple')
    await ui.click('Agregar destinatario')
    await modal.getByLabel('Destinatario *').fill('Encargado de calidad')
    await p.setViewportSize({ width: 390, height: 844 })
    assert(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await ui.click('Guardar seguimiento')
    await modal.waitFor({ state: 'hidden' })
    await ui.see('Actualizar seguimiento')
    const follow = await p.getByRole('link', { name: 'PDF de seguimiento' }).getAttribute('href')
    const receipt = await p.request.get(kit.url + follow)
    assert.equal(receipt.status(), 200)
    const path = kit.out + '/seguimiento.pdf'
    writeFileSync(path, await receipt.body())
    const updated = execFileSync('pdftotext', [path, '-'], { encoding: 'utf8' })
    assert.match(updated, /Proyectista de ensayo/)
    assert.match(updated, /Encargado de calidad/)
    assert.deepEqual(bytes, await (await p.request.get(kit.url + link)).body())
    console.log('Seguimiento ABC en móvil y PDF original inmutable verificados')
  }
  await p.context().close()
  if (!cloud) {
    await kit.stop()
    await kit.launch()
  }
  await enter('FIELD')
  await ui
    .field('Observación de terreno')
    .fill('¿Se emitió alguna consulta sobre la luz libre de V-01 en el baño del departamento 304?')
  await ui.click('Investigar antecedentes')
  await waitAnalysis()
  await p.locator('.findings').getByText('RDI similar existente').waitFor()
  await p.locator('.findings .source').filter({ hasText: folio }).first().waitFor()
  await capture('07-memoria')
  console.log('Recuperada tras emisión', folio, elapsed)
  writeFileSync(kit.out + '/tiempos.json', JSON.stringify(elapsed, null, 2))
  if (!offline) return
  p = await kit.page(true)
  ui = controls(p)
  await ui.field('Observación de terreno').waitFor()
  await capture('08-telefono', false)
  await ui.field('Observación de terreno').fill(multipleExample)
  await ui.click('Investigar antecedentes')
  await waitAnalysis()
  assert.equal(await p.locator('section.issue').count(), 3)
  await ui.click('Aceptar aclaración')
  await ui.click('Confirmar cierre')
  await p.locator('dialog').waitFor({ state: 'hidden' })
  await ui.click('Reconocer coincidencia')
  await ui.click('Confirmar cierre')
  await p.locator('dialog').waitFor({ state: 'hidden' })
  assert.equal(await p.getByText('Cerrada sin emisión').count(), 2)
  await capture('09-tres-casos')
  await ui.click('Nueva investigación')
  await ui.field('Observación de terreno').fill(openingExample)
  assert.deepEqual(await p.locator('.observation-actions button').allTextContents(), [
    'Investigar antecedentes',
  ])
  await ui.click('Investigar antecedentes')
  await waitAnalysis()
  await ui.click('Crear RDI igualmente')
  await ui.field('Asunto').fill('Prueba móvil')
  await ui.click('Evidencias')
  await waitAnalysis()
  assert.equal(await p.locator('.findings > button.primary').count(), 0)
  await ui.click('Borrador')
  assert.equal(await ui.field('Asunto').inputValue(), 'Prueba móvil')
  await capture('10-editor-movil')
  await ui.profile('Diego Muñoz')
  assert.equal(await ui.field('Asunto').inputValue(), 'Prueba móvil')
  await ui.click('Documentación')
  await p.locator('.listrow').filter({ hasText: 'A-103' }).getByText('Nueva revisión').click()
  await p.locator('input[type=file]').setInputFiles('fixtures/A-103-05.pdf')
  assert.equal(await p.locator('dialog input[name=rev]').inputValue(), '05')
  assert.equal(await p.locator('dialog input[name=code]').isEditable(), false)
  await ui.click('Guardar revisión')
  await p.locator('dialog').waitFor({ state: 'hidden' })
  await p.locator('.listrow').filter({ hasText: 'A-103' }).filter({ hasText: 'Rev. 05' }).waitFor()
  await capture('11-revision')
  console.log('Móvil, cierre, guardado y carga verificados')
}
try {
  await main()
} catch (e) {
  if (p && !p.isClosed() && !cloud) {
    await p.screenshot({ path: path('fallo'), fullPage: true })
    console.log('Aviso', await p.locator('[role="alert"]').allTextContents())
  }
  if (cloud) throw Error('Fallo del recorrido de nube. Revisar proyecto de ensayo y cuentas.')
  throw e
} finally {
  await kit.close()
}
