import assert from 'node:assert/strict'
import test from 'node:test'
import { rdiDescription } from '../lib/rdi-description'
import { draft } from '../server/workflow'
import { proposal } from '../lib/proposal'

test('La materia y la descripción no heredan la transcripción de un asunto genérico', () => {
  const text = 'Estoy revisando el cerramiento y las medidas no me calzan.'
  const issue = { id: 'i', authorId: 'a', text, subject: text, location: '', element: '', disciplines: '' }
  const { content } = draft(issue, { id: 'a', name: 'Autor', role: 'office' })
  assert.equal(content.subject, '')
  assert.equal(rdiDescription(text, text, []), '')
  assert.equal(
    rdiDescription('El profesional informa que se suspendió el montaje.', text, []),
    'Se informó que se suspendió el montaje.',
  )
  const finding = {
    outcome: 'new' as const,
    verified: true,
    planDisciplines: 'Estructuras',
    subject: 'Cerramiento exterior',
    summary: text + '\nLa observación informa una diferencia de altura.',
    question: '¿Qué altura corresponde?',
    actions: [],
    pending: '',
    sources: [],
  }
  const result = proposal(issue, content, finding)
  assert.equal(result.disciplines, 'Estructuras')
  assert.equal(result.subject, finding.subject)
  assert.equal(result.background, 'Se observó una diferencia de altura.')
  assert.equal(result.text, text)
  assert.equal(
    proposal(issue, { ...result, disciplines: 'Arquitectura' }, finding).disciplines,
    'Arquitectura',
  )
})
