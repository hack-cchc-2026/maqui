import assert from 'node:assert/strict'
import { controls, harness } from './harness.mjs'

const kit = await harness('offline')
try {
  await kit.launch()
  const p = await kit.page(true)
  const { click, field } = controls(p)
  await p.locator('input[name=name]').fill('Control de límites')
  await click('Crear obra')
  await click('Nueva investigación')
  await field('Observación de terreno').fill('Falta definir la posición de la puerta del vestíbulo.')
  let attempts = 0
  await p.route('**/api/work', (route) => {
    const req = route.request()
    if (req.method() !== 'POST' || req.postDataJSON().action !== 'analyze') return route.continue()
    attempts++
    if (attempts === 2) {
      // Confirmar en servidor pero perder el evento final en tránsito.
      return route.fetch().then(async (response) => {
        assert.equal(response.status(), 200)
        assert.match(await response.text(), /attemptId/)
        await route.fulfill({
          status: 200,
          contentType: 'application/x-ndjson',
          body: '{"heartbeat":true}\n',
        })
      })
    }
    if (attempts > 2) return route.continue()
    const lines = [
      { heartbeat: true },
      { activity: 'Lámina abierta · A-01 rev. 3 · pág. 2' },
      { limit: 'views', error: 'Se alcanzó el límite de 10 vistas. Indica una página concreta.' },
    ]
    return route.fulfill({
      status: 200,
      contentType: 'application/x-ndjson',
      body: lines.map((x) => JSON.stringify(x) + '\n').join(''),
    })
  })
  await click('Investigar antecedentes')
  const notice = p.locator('.findings [role=alert]')
  await notice.waitFor()
  assert.match(await notice.innerText(), /Investigación incompleta/)
  assert.match(await notice.innerText(), /10 vistas/)
  await notice.locator('summary').click()
  await notice.getByText(/Lámina abierta/).waitFor()
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await click('Aportar contexto')
  const input = p.locator('dialog textarea')
  assert.match(await input.inputValue(), /vestíbulo/)
  await input.fill('Falta definir la posición de la puerta del vestíbulo según la lámina A-01, página 2.')
  await click('Actualizar y volver a investigar')
  await p.locator('.findings .highlight').waitFor()
  assert.equal(await notice.count(), 0)
  assert.equal(attempts, 2)
  console.log('Aviso, actividad, observación conservada y segundo intento verificados en móvil.')
  // Simulate an expired provider request, without running a model.
  const data = await p.request.get(kit.url + '/api/work').then((response) => response.json())
  const issue = data.issues[0]
  const retry = crypto.randomUUID()
  let verified = false
  await p.route('**/api/work', async (route) => {
    const req = route.request()
    if (req.method() !== 'POST' || req.postDataJSON().action !== 'analyze') return route.fallback()
    const body = req.postDataJSON()
    assert.equal(body.id, issue.id)
    if (!body.retryVerification) {
      issue.finding = {
        ...issue.finding,
        outcome: 'review',
        attemptId: retry,
        retryUntil: Date.now() + 60000,
        verified: false,
        subject: 'Se agotó el tiempo de verificación',
      }
    } else {
      assert.equal(body.retryVerification, retry)
      assert.notEqual(body.attemptId, retry)
      verified = true
      issue.finding = {
        ...issue.finding,
        outcome: 'clear',
        attemptId: body.attemptId,
        retryUntil: undefined,
        verified: true,
        subject: 'Lectura confirmada',
      }
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/x-ndjson',
      body: JSON.stringify(data) + '\n',
    })
  })
  await click('Volver a investigar')
  const retryButton = p.getByRole('button', { name: 'Reintentar verificación', exact: true })
  await retryButton.waitFor()
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await retryButton.click()
  await p.getByText('Lectura confirmada', { exact: true }).waitFor()
  assert(verified)
  assert.equal(await retryButton.count(), 0)
  console.log('Reintento de la verificación vinculado al intento previo en móvil.')
} finally {
  await kit.close()
}
