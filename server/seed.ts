import type { Member, Role, Topic } from '../lib/types'
import { addDocument, storeFile, type Query, type Scope } from './db'
import { insertTopic, persist } from './repository'
import { draft, event } from './workflow'
import { samples, renderRdi } from './pdf'

export const names = { field: 'Camila Soto', office: 'Diego Muñoz', admin: 'Valentina Rojas' }
const localIds = { field: 'field', office: 'office', admin: 'admin' }
export const site = { id: 'robles', name: 'Edificio Los Robles' }
export async function seed(q: Query, storage?: Scope['storage'], ids: Record<Role, string> = localIds) {
  const actors: Record<Role, Member> = {
    field: { role: 'field', id: ids.field, name: names.field },
    office: { role: 'office', id: ids.office, name: names.office },
    admin: { role: 'admin', id: ids.admin, name: names.admin },
  }
  await q('insert into rdif.sites(id,name,next_folio) values ($1,$2,15),($3,$4,1)', [
    site.id,
    site.name,
    'sur',
    'Conjunto Parque Sur',
  ])
  for (const actor of Object.values(actors)) {
    for (const s of actor.role === 'field' ? [site.id] : [site.id, 'sur']) {
      await q('insert into rdif.members(site_id,id,name,role) values ($1,$2,$3,$4)', [
        s,
        actor.id,
        actor.name,
        actor.role,
      ])
    }
  }
  const ctx = { q, site, storage }
  for (const { doc, bytes } of await samples()) await addDocument(ctx, doc, bytes)
  const duct: Topic = {
    text: 'En el baño del 304, la viga V-12 ocupa parte del espacio previsto para el ducto de ventilación.',
    location: 'Torre B · Piso 3 · Departamento 304 · Baño',
    subject: 'Cruce de V-12 con el ducto de ventilación',
    element: 'Ducto de ventilación y viga V-12',
    disciplines: 'Ventilación · Estructuras',
  }
  const issue = await insertTopic(q, site.id, ids.office, 'seed-14', 0, duct.text, duct)
  const r = draft(issue, actors.office)
  r.content.question = '¿Qué trazado del ducto de ventilación debe considerarse en el cruce con la viga V-12?'
  r.content.pending = 'Definición del trazado.'
  r.signatures = [event(actors.office, 1, 'Firma'), event(actors.admin, 1, 'Firma')]
  r.events.push(...r.signatures, {
    ...event(actors.admin, 1, 'Emisión'),
    emission: { priority: 'Media', required: '2027-02-15' },
  })
  r.state = 'issued'
  r.folio = 'RDI-014'
  r.issuedAt = r.updatedAt = r.events.at(-1)!.at
  const pdfId = crypto.randomUUID()
  await storeFile(ctx, pdfId, await renderRdi(r, site), 'emissions')
  await persist(q, site.id, r, undefined, undefined, pdfId)

  const pending: Topic = {
    text: 'Falta confirmar la posición de la llave de paso en la cocina del departamento 502.',
    location: 'Torre B · Piso 5 · Departamento 502 · Cocina',
    subject: 'Ubicación de la llave de paso',
    element: 'Llave de paso',
    disciplines: 'Sanitaria',
  }
  const other = await insertTopic(q, site.id, ids.field, 'seed-draft', 0, pending.text, pending)
  await persist(q, site.id, draft(other, actors.field))
}
