import type { Finding, Investigation } from '../lib/types'
import type { ReviewControl } from './verification-retry'
import { AnalysisError, scope } from './research'

export { split } from './topics'
export { AnalysisError } from './research'

export async function analyze(input: Investigation, review?: ReviewControl): Promise<Finding> {
  const scoped = scope(input)
  try {
    if (process.env.RDIF_AI === 'demo') return await (await import('./simulation')).simulate(scoped)
    if (process.env.RDIF_AI === 'openai')
      return await (await import('./luna')).investigate(scoped, undefined, review)
    throw new AnalysisError('Configura RDIF_AI antes de iniciar la investigación.')
  } catch (error) {
    if (error instanceof AnalysisError) throw error
    throw new AnalysisError(
      'No se pudo completar la investigación. Conservamos el caso para que puedas reintentar.',
    )
  }
}
