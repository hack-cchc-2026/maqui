import { AnalysisError } from './research'

export const budget = {
  views: 10,
  calls: 22,
  turns: 17,
  characters: 18_000_000,
  durationMs: 180_000,
  operationMs: 18_000,
  requestMs: 60_000,
  verificationMs: 75_000,
  corrections: 2,
  catalog: 120,
  history: 80,
} as const

const guidance = {
  views:
    'Se alcanzó el límite de ' +
    budget.views +
    ' vistas. En «Aportar contexto» indica el código del plano, la revisión, la página y el sector que quieres comparar.',
  calls:
    'Se alcanzó el límite de ' +
    budget.calls +
    ' operaciones. Divide la consulta y compara un solo elemento por investigación.',
  turns:
    'Luna agotó los ' +
    budget.turns +
    ' turnos de análisis. Acota la observación a una pregunta y señala las láminas pertinentes.',
  characters:
    'Las imágenes superan el límite de ' +
    budget.characters.toLocaleString('es-CL') +
    ' caracteres codificados. Selecciona un recorte del detalle o indica qué página revisar primero.',
  durationMs:
    'La investigación alcanzó los ' +
    budget.durationMs / 1000 +
    ' segundos. Indica un sector y una página concretos antes de reintentar.',
  operationMs:
    'Una operación superó los ' +
    budget.operationMs / 1000 +
    ' segundos. Comprueba que la lámina se abra en el visor y vuelve a intentarlo.',
  requestMs:
    'El proveedor no respondió en el plazo de ' +
    budget.requestMs / 1000 +
    ' segundos por solicitud. Espera un momento antes de reintentar.',
  verificationMs:
    'El proveedor no respondió en los ' +
    budget.verificationMs / 1000 +
    ' segundos de la segunda lectura. La propuesta sigue sin verificar.',
  corrections:
    'Tras ' +
    budget.corrections +
    ' correcciones, Luna no pudo validar la propuesta. Comprueba las referencias en el visor y aclara la observación.',
  catalog:
    'El catálogo consultado supera las ' +
    budget.catalog +
    ' fichas vigentes. Revisa los archivos en Documentación y continúa manualmente. Repetir la consulta con el mismo catálogo no resuelve el límite.',
  history:
    'El historial supera las ' +
    budget.history +
    ' RDI emitidas. Busca antecedentes en el registro de RDI y continúa manualmente.',
  provider:
    'El proveedor de IA limitó temporalmente las solicitudes (HTTP 429). Espera antes de reintentar o continúa con el borrador manual.',
}
export type LimitKind = keyof typeof guidance
export class AnalysisLimit extends AnalysisError {
  constructor(
    readonly limit: LimitKind,
    reference?: string,
  ) {
    super(guidance[limit] + (reference ? ' Referencia ' + reference + '.' : ''))
  }
}
export function checkBudget(limit: keyof typeof budget, count: number) {
  if (count > budget[limit]) throw new AnalysisLimit(limit)
}
