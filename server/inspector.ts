import { z } from 'zod'
import { pageSize, tables, type TableName, type DataPage } from '../lib/inspector'
import { accounts, scoped, type Session } from './db'
import { allowed, ensure } from './input'

export const inspection = z.strictObject({
  siteId: z.string().min(1).max(160),
  table: z.enum(Object.keys(tables) as [TableName, ...TableName[]]),
  search: z.string().trim().max(120).default(''),
  filter: z.string().max(160).default(''),
  page: z.number().int().min(0).max(1000000).default(0),
  sort: z.number().int().nonnegative().optional(),
  descending: z.boolean().default(false),
})

const outcome = `case i.finding->>'outcome'
  when 'new' then 'Nueva RDI sugerida' when 'clear' then 'Aclarada' when 'missing' then 'Falta contexto'
  when 'review' then 'En revisión' when 'similar' then 'RDI similar' else 'Sin resultado' end`
const rdiState = `case r.state when 'draft' then 'Borrador' when 'office' then 'Oficina técnica'
  when 'admin' then 'Administración' when 'returned' then 'Devuelta' when 'issued' then 'Emitida'
  when 'approved' then 'Aprobada' when 'closed' then 'Cerrada' end`
const title = `coalesce(nullif(i.finding->>'subject',''),nullif(i.topic->>'subject',''),i.topic->>'text')`
const latest = `join rdif.versions v on v.site_id=r.site_id and v.rdi_id=r.id and v.version=r.version`
const usage = `i.finding->'usage'`
// Each projection is site-scoped and allowlisted. Never return entire JSON snapshots,
// session rows, binary files or index payloads, even in the record detail.
const views: Record<TableName, { order: string; sql: string }> = {
  revisions: {
    order: '1,4 desc',
    sql: `
    select r.code "Código",r.title "Título",r.rev "Revisión",case when r.current then 'Vigente' else 'Anterior' end "Estado",
      r.discipline "Especialidad",r.pages "Páginas",octet_length(f.bytes) "Tamaño",
      r.type "Tipo de documento",case when x.revision_id is null then 'Sin índice guardado' else 'Indexado' end "Índice local",
      r.id "ID", f.sha256 "SHA-256"
    from rdif.revisions r join rdif.files f using(site_id,id)
    left join rdif.document_index x on x.site_id=r.site_id and x.revision_id=r.id and x.sha256=f.sha256
    where r.site_id=$1`,
  },
  issues: {
    order: '5 desc',
    sql: `
    select ${title} "Asunto",m.name "Autor",
      case when i.closed then 'Cerrada' when r.id is not null then 'Con RDI' else 'Abierta' end "Estado",
      ${outcome} "Resultado",i.created_at "Creación",
      i.topic->>'text' "Observación",i.finding->>'summary' "Conclusión",i.finding->>'question' "Pregunta",
      i.finding->>'pending' "Pendiente",i.topic->>'location' "Ubicación",
      (select string_agg(item,chr(10)) from jsonb_array_elements_text(i.finding->'actions') a(item)) "Actividad de Luna",
      i.id "ID", r.id "ID de RDI"
    from rdif.issues i join rdif.members m on m.site_id=i.site_id and m.id=i.author_id
    left join rdif.rdis r on r.site_id=i.site_id and r.issue_id=i.id where i.site_id=$1`,
  },
  rdis: {
    order: '5 desc',
    sql: `
    select v.content->>'subject' "Asunto",r.folio "Folio",${rdiState} "Estado",r.version "Versión",r.updated_at "Actualización",
      v.content->>'background' "Descripción",v.content->>'question' "Consulta",v.content->>'disciplines' "Especialidades",
      r.issued_at "Emisión", e.snapshot->'by'->>'name' "Emisor",e.snapshot->'emission'->>'priority' "Prioridad",
      e.snapshot->'emission'->>'required' "Respuesta requerida",r.id "ID", r.issue_id "ID de investigación"
    from rdif.rdis r ${latest}
    left join rdif.events e on e.site_id=r.site_id and e.rdi_id=r.id and e.snapshot->>'action'='Emisión'
    where r.site_id=$1`,
  },
  versions: {
    order: '6 desc',
    sql: `
    select v.content->>'subject' "Asunto",r.folio "Folio",v.version "Versión",
      case when r.version=v.version then 'Actual' else 'Anterior' end "Estado",
      e.snapshot->'by'->>'name' "Autor",(e.snapshot->>'at')::timestamptz "Fecha",
      v.content->>'background' "Descripción",v.content->>'question' "Consulta",
      v.content->>'disciplines' "Especialidades",r.id "ID de RDI",concat(r.id,'/',v.version) "ID"
    from rdif.versions v join rdif.rdis r on r.site_id=v.site_id and r.id=v.rdi_id
    left join lateral (select snapshot from rdif.events where site_id=v.site_id and rdi_id=v.rdi_id
      and version=v.version order by ordinal limit 1) e on true where v.site_id=$1`,
  },
  evidence: {
    order: '1,2,4',
    sql: `
    select ${title} "Asunto", s->>'code' "Código",s->>'rev' "Revisión",(s->>'page')::int "Página",
      case when s->>'precedence'='true' then 'Prelación' when s->>'kind'='used' then 'Utilizada'
        when s->>'kind'='discarded' then 'Descartada' else 'Consultada' end "Tipo",s->>'value' "Lectura",
      s->>'note' "Detalle",s->>'criterion' "Criterio",s->>'docId' "ID de documento",i.id "ID de investigación",
      concat(i.id,'/',n) "ID"
    from rdif.issues i cross join lateral jsonb_array_elements(i.finding->'sources') with ordinality src(s,n)
    where i.site_id=$1`,
  },
  usage: {
    order: '4 desc nulls last',
    sql: `
    select ${title} "Investigación",(${usage}->>'input')::bigint "Entrada",(${usage}->>'output')::bigint "Salida",
      (${usage}->>'total')::bigint "Total",jsonb_array_length(${usage}->'calls') "Llamadas",
      case when ${usage}->>'total' is null then 'Sin datos' when ${usage}->>'complete'='true' then 'Completa' else 'Parcial' end "Medición",
      (i.finding->'timing'->>'totalMs')::bigint "Duración",(${usage}->>'cached')::bigint "En caché",
      (${usage}->>'reasoning')::bigint "Razonamiento",
      (select string_agg(concat(n,'. ',case c->>'stage' when 'research' then 'Investigación' when 'verification' then 'Verificación'
        else 'Contexto' end,' · ',coalesce(c->>'effort','—'),' · ',coalesce(c->>'total','—'),' tokens · ',
        coalesce(c->>'durationMs','—'),' ms · HTTP ',coalesce(c->>'status','—')),chr(10) order by n)
        from jsonb_array_elements(${usage}->'calls') with ordinality calls(c,n)) "Desglose por llamada",
      i.created_at "Creación", i.id "ID"
    from rdif.issues i where i.site_id=$1 and i.finding is not null`,
  },
  events: {
    order: '5 desc',
    sql: `
    select e.snapshot->>'action' "Acción",v.content->>'subject' "Asunto",e.snapshot->'by'->>'name' "Responsable",
      e.version "Versión",(e.snapshot->>'at')::timestamptz "Fecha",
      r.folio "Folio",e.snapshot->>'reason' "Motivo",e.snapshot->'follow'->>'answer' "Respuesta",
      r.id "ID de RDI",concat(r.id,'/',e.ordinal) "ID"
    from rdif.events e join rdif.rdis r on r.site_id=e.site_id and r.id=e.rdi_id
    join rdif.versions v on v.site_id=e.site_id and v.rdi_id=e.rdi_id and v.version=e.version where e.site_id=$1`,
  },
  members: {
    order: '1',
    sql: `
    select m.name "Nombre",case m.role when 'admin' then 'Administrador de obra' when 'office' then 'Jefe de oficina técnica' else 'Jefe de terreno' end "Cargo",
      a.email "Correo",case when m.active then 'Activo' else 'Inactivo' end "Estado",
      case when m.active and m.can_upload then 'Sí' else 'No' end "Carga de PDF",m.id "ID"
    from rdif.members m join rdif.accounts a on a.id=m.id where m.site_id=$1`,
  },
}

const summary = `select
  (select count(*)::int from rdif.revisions where site_id=$1) revisions,
  (select count(*)::int from rdif.rdis where site_id=$1) rdis,
  (select count(*)::int from rdif.versions where site_id=$1) versions,
  (select count(*)::int from rdif.events where site_id=$1) events,
  (select count(*)::int from rdif.members where site_id=$1) members,
  (select coalesce(sum(octet_length(bytes)),0)::float8 from rdif.files where site_id=$1) bytes,
  count(*)::int issues, count(i.finding)::int usage,
  coalesce(sum(jsonb_array_length(i.finding->'sources')),0)::int evidence,
  sum((${usage}->>'total')::bigint)::float8 tokens,
  count(*) filter (where i.finding is not null and ${usage}->>'complete' is distinct from 'true')::int partial
  from rdif.issues i where i.site_id=$1`

export async function inspectData(actor: Session, input: z.infer<typeof inspection>): Promise<DataPage> {
  allowed(accounts() && actor.account && actor.account.id === actor.userId && actor.siteId === input.siteId)
  return scoped(actor, false, async ({ q, user, site }) => {
    allowed(
      user.role === 'admin' &&
        (await q('select 1 from rdif.installation where owner_id=$1', [user.id])).length === 1,
    )
    const { table, search, filter, sort, descending, page } = input
    const { columns, filter: field } = tables[table]
    const view = views[table]
    ensure(sort === undefined || sort < columns.length, 'Columna no válida.', 422)
    // Only fixed projections and validated ordinal positions enter the SQL.
    const order = sort === undefined ? view.order : sort + 1 + (descending ? ' desc' : ' asc') + ' nulls last'
    const [data] = await q<Pick<DataPage, 'total' | 'rows' | 'options'>>(
      `
      with records as (${view.sql}),
      matched as (select * from records d where ($2='' or exists
        (select from jsonb_each_text(to_jsonb(d)) t where strpos(lower(t.value),lower($2))>0))
        and ($3='' or to_jsonb(d)->>$4::text=$3))
      select (select count(*)::int from matched) total,
        coalesce((select jsonb_agg(r) from (select * from matched order by ${order}, "ID" limit ${pageSize} offset $5) r),'[]') as rows,
        coalesce((select jsonb_agg(distinct to_jsonb(d)->>$4::text) from records d),'[]') as options`,
      [site.id, search, filter, field, page * pageSize],
    )
    const [{ bytes, tokens, partial, ...counts }] = await q<
      DataPage['counts'] & Pick<DataPage, 'bytes' | 'tokens' | 'partial'>
    >(summary, [site.id])
    return { ...data, counts, bytes, tokens, partial }
  })
}
