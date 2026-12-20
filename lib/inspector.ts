// The order of the visible columns matches the projections in server/inspector.
export const tables = {
  revisions: {
    label: 'Documentos',
    columns: ['Código', 'Título', 'Revisión', 'Estado', 'Especialidad', 'Páginas', 'Tamaño'],
    filter: 'Estado',
  },
  issues: {
    label: 'Investigaciones',
    columns: ['Asunto', 'Autor', 'Estado', 'Resultado', 'Creación'],
    filter: 'Estado',
  },
  rdis: {
    label: 'RDI',
    columns: ['Asunto', 'Folio', 'Estado', 'Versión', 'Actualización'],
    filter: 'Estado',
  },
  versions: {
    label: 'Versiones',
    columns: ['Asunto', 'Folio', 'Versión', 'Estado', 'Autor', 'Fecha'],
    filter: 'Estado',
  },
  evidence: {
    label: 'Evidencias',
    columns: ['Asunto', 'Código', 'Revisión', 'Página', 'Tipo', 'Lectura'],
    filter: 'Tipo',
  },
  usage: {
    label: 'Consumo de Luna',
    columns: ['Investigación', 'Entrada', 'Salida', 'Total', 'Llamadas', 'Medición', 'Duración'],
    filter: 'Medición',
  },
  events: {
    label: 'Actividad',
    columns: ['Acción', 'Asunto', 'Responsable', 'Versión', 'Fecha'],
    filter: 'Acción',
  },
  members: {
    label: 'Equipo',
    columns: ['Nombre', 'Cargo', 'Correo', 'Estado', 'Carga de PDF'],
    filter: 'Cargo',
  },
} as const
export type TableName = keyof typeof tables
export const pageSize = 25
export type DataRow = Record<string, string | number | null>
export type DataPage = {
  rows: DataRow[]
  total: number
  options: string[]
  counts: Record<TableName, number>
  bytes: number
  tokens: number | null
  partial: number
}
