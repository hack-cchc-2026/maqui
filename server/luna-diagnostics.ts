import type { ReasoningEffort } from '../lib/types'
import { LunaUsageMeter } from './luna-usage'
import { randomBytes } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { ModelBehaviorError, ModelRefusalError, ToolCallError } from '@openai/agents'
import OpenAI from 'openai'
import { ZodError } from 'zod'
import { AnalysisError } from './research'
import { AnalysisLimit } from './limits'

const transient = new Set([408, 500, 502, 503, 504])
const network = new Set(['ECONNRESET', 'EAI_AGAIN', 'ETIMEDOUT', 'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT'])

function networkFailure(error: unknown) {
  for (let i = 0; error instanceof Error && i < 4; i++, error = error.cause)
    if ('code' in error && typeof error.code === 'string' && network.has(error.code)) return true
  return false
}

// Do not shorten a provider's backoff. If it is long, leave retrying to the user.
function waitForRetry(headers: Headers) {
  const ms = headers.get('retry-after-ms')
  const after = headers.get('retry-after')
  if (ms !== null) return ms.trim() ? Number(ms) : NaN
  if (after === null) return 350
  if (!after.trim()) return NaN
  return Number.isFinite(Number(after)) ? Number(after) * 1000 : Math.max(0, Date.parse(after) - Date.now())
}

function classify(error: unknown) {
  let tool = false
  for (let i = 0; error instanceof Error && i < 5; i++) {
    if (error instanceof AnalysisLimit) return { kind: error.limit, limit: error }
    if (error instanceof OpenAI.APIConnectionTimeoutError)
      return { kind: 'requestMs', limit: new AnalysisLimit('requestMs') }
    if (error instanceof OpenAI.APIConnectionError)
      return {
        kind: 'connection',
        hint: 'El servidor no pudo comunicarse con el proveedor. Reintenta en unos instantes.',
      }
    if (error instanceof OpenAI.APIError) {
      const status = error.status
      if (status === 429) return { kind: 'provider', status, limit: new AnalysisLimit('provider') }
      if (status === 401 || status === 403)
        return { kind: 'access', status, hint: 'Solicita al administrador que revise el acceso al modelo.' }
      if (status && transient.has(status))
        return {
          kind: 'unavailable',
          status,
          hint: 'El proveedor tuvo un fallo temporal. Espera un momento antes de reintentar.',
        }
      return {
        kind: 'request',
        status,
        hint: 'El proveedor rechazó la solicitud. Revisa la configuración del modelo con el administrador.',
      }
    }
    if (error instanceof ModelRefusalError)
      return {
        kind: 'refusal',
        hint: 'El modelo rechazó la consulta. Revisa la observación antes de reintentar.',
      }
    if (error instanceof ModelBehaviorError || error instanceof ZodError || error instanceof SyntaxError)
      return {
        kind: 'format',
        hint: 'La respuesta del modelo tuvo un formato inesperado. Reintenta para obtener una respuesta verificable.',
      }
    if (error instanceof ToolCallError) tool = true
    error = error instanceof ToolCallError ? error.error : error.cause
  }
  return tool
    ? { kind: 'tool', hint: 'Falló una operación de investigación. Revisa las fuentes y reintenta.' }
    : {
        kind: 'internal',
        hint: 'Ocurrió un error interno. Si se repite, comparte la referencia con el administrador.',
      }
}

// One instance per investigation. Neither the diagnostic nor its reference identifies a user or document.
export class LunaDiagnostics {
  readonly ref = 'LUNA-' + randomBytes(5).toString('hex').toUpperCase()
  private readonly start = performance.now()
  readonly usage = new LunaUsageMeter()
  verificationEffort: ReasoningEffort = 'high'
  private retried = false
  stage: 'context' | 'research' | 'verification' = 'context'

  constructor(private readonly transport: typeof fetch = fetch) {}

  // Solo identificadores de reglas definidos por el servidor. El detalle legible
  // se entrega al usuario autorizado y nunca se incluye en el journal.
  rejection(kind: string, rejection?: number) {
    this.log('validation', /^[a-z_]{2,48}$/.test(kind) ? kind : 'validation', undefined, rejection)
  }

  private log(event: 'retry' | 'failure' | 'validation', kind: string, status?: number, rejection?: number) {
    // Never serialize errors, user text, upstream headers, URLs, stack traces or request payloads.
    console.warn(
      'RDIF Luna',
      JSON.stringify({
        ref: this.ref,
        event,
        stage: this.stage,
        kind,
        status,
        rejection,
        elapsedMs: Math.round(performance.now() - this.start),
        requests: this.usage.snapshot().calls.length,
        retried: this.retried,
      }),
    )
  }

  // The SDK's own retries are disabled. Reuse its signal, so the wait and both HTTP calls
  // share the same timeout. Do not restart a runner turn, invoke a tool again, or repeat a DB write.
  readonly fetch: typeof fetch = async (url, options) => {
    const signal = options?.signal
    signal?.throwIfAborted()
    const send = () =>
      this.usage.send(
        this.stage,
        async () => this.transport(url, options),
        this.stage === 'verification' ? this.verificationEffort : 'high',
      )
    if (
      this.stage === 'context' ||
      this.retried ||
      !signal ||
      options.method !== 'POST' ||
      typeof options.body !== 'string' ||
      !/\/responses\/?$/.test(String(url).split(/[?#]/, 1)[0])
    )
      return send()
    let wait = 350
    let status: number | undefined
    let response: Response | undefined
    try {
      response = await send()
    } catch (error) {
      if (!networkFailure(error) || signal.aborted || this.retried) throw error
    }
    if (response) {
      status = response.status
      if (!transient.has(status) || response.headers.get('x-should-retry') === 'false' || this.retried)
        return response
      wait = waitForRetry(response.headers)
      if (!Number.isFinite(wait) || wait < 0 || wait > 1500) return response
    }
    signal.throwIfAborted()
    this.retried = true
    void response?.body?.cancel().catch(() => {})
    await pause(wait, undefined, { signal })
    signal.throwIfAborted()
    this.log('retry', status ? 'unavailable' : 'connection', status)
    return send()
  }

  noProposal() {
    this.log('failure', 'no_proposal')
    return new AnalysisError(
      'Luna no entregó una propuesta verificable. Reintenta o aporta contexto. Referencia ' + this.ref + '.',
    )
  }

  canRetryVerification(error: unknown) {
    return (
      this.stage === 'verification' &&
      ['requestMs', 'verificationMs', 'durationMs', 'connection', 'unavailable', 'provider'].includes(
        classify(error).kind,
      )
    )
  }

  failure(error: unknown) {
    const reason = classify(error)
    if (this.stage === 'verification' && reason.kind === 'requestMs') {
      this.log('failure', 'verificationMs')
      return new AnalysisLimit('verificationMs', this.ref)
    }
    this.log('failure', reason.kind, reason.status)
    if (reason.limit?.limit === 'requestMs' && this.stage === 'context')
      return new AnalysisError(
        'El proveedor no respondió a tiempo. Vuelve a investigar. Referencia ' + this.ref + '.',
      )
    if (reason.limit) return new AnalysisLimit(reason.limit.limit, this.ref)
    const status = reason.status ? ' (HTTP ' + reason.status + ')' : ''
    const lead =
      this.stage === 'verification' ? 'La segunda lectura no terminó' : 'Luna no completó la investigación'
    return new AnalysisError(lead + status + '. ' + reason.hint + ' Referencia ' + this.ref + '.')
  }
}
