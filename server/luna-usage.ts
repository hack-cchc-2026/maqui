import type { LunaUsage, LunaCall, ReasoningEffort } from '../lib/types'

export const reasoning = { effort: 'high' } as const

function count(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
}

// A new meter belongs to exactly one investigation. Observe the non-streaming
// Responses requests below both SDKs, including rejected drafts and retries.
export class LunaUsageMeter {
  private readonly calls: LunaCall[] = []

  async send(
    stage: LunaCall['stage'],
    send: () => Promise<Response>,
    effort: ReasoningEffort = reasoning.effort,
  ) {
    const call: LunaCall = { stage, effort }
    this.calls.push(call)
    const start = performance.now()
    try {
      const response = await send()
      call.status = response.status
      try {
        // Keep the SDK's body untouched. Never retain the response or any text.
        const usage = (await response.clone().json())?.usage
        const input = usage?.input_tokens
        const output = usage?.output_tokens
        const total = usage?.total_tokens
        const cached = usage?.input_tokens_details?.cached_tokens
        const thinking = usage?.output_tokens_details?.reasoning_tokens
        if (count(input) && count(output) && count(input + output)) {
          call.input = input
          call.output = output
          call.total = count(total) ? total : input + output
          if (count(cached) && cached <= input) call.cached = cached
          if (count(thinking) && thinking <= output) call.reasoning = thinking
        } else if (count(total)) call.total = total
      } catch {
        // No usage from a proxy error, interrupted body or invalid JSON.
        // Let the SDK handle the original response as usual.
      }
      return response
    } finally {
      call.durationMs = Math.round(performance.now() - start)
    }
  }

  snapshot(previous: LunaCall[] = []): LunaUsage {
    const calls = [...previous, ...this.calls].map((call) => ({ ...call }))
    const sum = (key: 'input' | 'output' | 'total' | 'cached' | 'reasoning') =>
      calls.reduce((n, call) => n + (call[key] ?? 0), 0)
    return {
      effort: calls.some((c) => c.effort === 'medium') ? 'mixed' : reasoning.effort,
      calls,
      complete: calls.every(
        (c) => c.input !== undefined && c.output !== undefined && c.total === c.input + c.output,
      ),
      input: sum('input'),
      output: sum('output'),
      total: sum('total'),
      // These are subsets. Missing detail is not evidence of zero usage.
      cached: calls.every((c) => c.cached !== undefined) ? sum('cached') : null,
      reasoning: calls.every((c) => c.reasoning !== undefined) ? sum('reasoning') : null,
    }
  }
}
