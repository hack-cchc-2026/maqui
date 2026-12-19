export const labels = {
  site: 'Obra',
  folio: 'Folio',
  date: 'Fecha de emisión',
  author: 'Solicitante',
  subject: 'Asunto',
  location: 'Ubicación',
  element: 'Elemento',
  disciplines: 'Especialidades',
  text: 'Observación',
  background: 'Antecedentes',
  question: 'Consulta formal',
  pending: 'Información pendiente',
  sources: 'Respaldos',
  signatures: 'Firmas',
}
export const styles = { formal: 'Formal', direct: 'Breve y directo', technical: 'Técnico detallado' }
export type Box = { field: keyof typeof labels; rect: [number, number, number, number] }
export type Template = { id: string; name: string; style: keyof typeof styles; boxes: Box[] }
