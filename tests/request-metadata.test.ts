import test from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import type { Doc, Source } from '../lib/types'
import { requestMetadata } from '../server/request-metadata'

function doc(code: string, type = 'Plano', discipline = 'General'): Doc {
  return { id: code, code, title: code, type, discipline, rev: '1', current: true, pages: 1 }
}
function cite(d: Doc): Source {
  return { docId: d.id, code: d.code, rev: d.rev, page: 1, kind: 'used', note: '' }
}
function files(texts: Record<string, string>) {
  return async (id: string) => {
    if (!(id in texts)) throw Error('No disponible')
    const pdf = await PDFDocument.create()
    pdf.addPage().drawText(texts[id], { x: 40, y: 700, size: 12 })
    return pdf.save()
  }
}

test('Identifica solo especialidades vigentes, usadas y con revisión y página válidas', async () => {
  const docs = [doc('A'), doc('B', 'Plano', 'Estructuras'), doc('C', 'Plano', 'Sanitaria')]
  const read = files({ A: 'Especialidad: Arquitectura', B: 'Ver planos de arquitectura' })
  const sources = docs.map(cite)
  const skip = { ...sources[2], kind: 'consulted' as const }
  assert.deepEqual(await requestMetadata(docs, [sources[0], sources[1], skip], read), {
    disciplines: 'Arquitectura · Estructuras',
  })
  assert.deepEqual(
    await requestMetadata(docs, [{ ...sources[0], rev: '0' }, { ...sources[1], page: 2 }, skip], read),
    {},
  )
  assert.deepEqual(await requestMetadata([{ ...docs[1], current: false }], sources, read), {})
})

test('Vincula el plano general con su partida sin heredar referencias a otros planos', async () => {
  const docs = [doc('P'), doc('ET', 'Especificaciones técnicas')]
  const read = files({
    P: 'Detalle de ventana exterior',
    ET: '2.1 Ventana exterior\nSegún planos y detalles de arquitectura.\n2.2 Ductos\nVer planos de ventilación.',
  })
  assert.deepEqual(await requestMetadata(docs, docs.map(cite), read), { disciplines: 'Arquitectura' })
  assert.deepEqual(await requestMetadata(docs, [cite(docs[0])], read), {})
  assert.deepEqual(
    await requestMetadata(
      docs,
      docs.map(cite),
      files({ P: 'Firma Arquitecto', ET: '2.1 Ventana exterior\nVer planos de arquitectura.' }),
    ),
    {},
  )
})

test('Exige un identificador de proyecto explícito y coincidente en las bases técnicas vigentes', async () => {
  const a = doc('BT', 'Bases técnicas')
  const b = doc('ET', 'Especificaciones técnicas')
  const read = files({
    BT: 'ID del proyecto: N-7721',
    ET: 'Código proyecto: P-009',
    BA: 'ID proyecto: P-009',
  })
  assert.deepEqual(await requestMetadata([a, b], [], read), {})
  assert.deepEqual(
    await requestMetadata([a, { ...b, current: false }, doc('BA', 'Bases administrativas')], [], read),
    { projectId: 'N-7721' },
  )
  assert.deepEqual(await requestMetadata([a, b], [], files({ BT: 'ID proyecto: N-7721' })), {})
  assert.deepEqual(await requestMetadata([a], [], files({ BT: 'CÓDIGO BIP: 40000000-0' })), {
    projectId: '40000000-0',
  })
  assert.deepEqual(
    await requestMetadata(
      [a],
      [],
      files({
        BT: 'ID: 5678\nROL: 120-21\nID proyecto: 120-123-LP08\nID proyecto: 12.345.678-9\nContrato: 999\nID licitación: 1356',
      }),
    ),
    {},
  )
})

test('La propuesta conserva la edición manual del ID y de las especialidades', async () => {
  const { proposal } = await import('../lib/proposal')
  const issue = {
    id: 'tema',
    authorId: 'autor',
    element: 'Vano',
    subject: 'Dintel',
    location: '',
    text: 'Duda de terreno',
    disciplines: 'Arquitectura',
  }
  const content = {
    ...issue,
    disciplines: 'Estructuras',
    form: { projectId: 'M-012' },
    background: '',
    question: '',
    pending: '',
    sources: [],
  }
  const result = proposal(issue, content, {
    outcome: 'new',
    summary: 'Se observó una diferencia.',
    question: '¿Cuál aplica?',
    pending: '',
    sources: [],
    actions: [],
  })
  assert.equal(result.disciplines, 'Estructuras')
  assert.equal(result.form?.projectId, 'M-012')
})
