import type { Finding } from '../lib/types'

type Span = { start: number; end?: number }

// One timer per attempt. Names are static UI labels, never document or model data.
export class InvestigationTimer {
  private readonly stages = new Map<string, Span[]>()
  private readonly start: number
  private end?: number

  constructor(private readonly now: () => number = () => performance.now()) {
    this.start = now()
  }

  private add(name: string, span: Span) {
    const spans = this.stages.get(name) ?? []
    spans.push(span)
    this.stages.set(name, spans)
  }

  // A provider call can be classified only after the response has arrived.
  interval(name: string, start: number, end: number): void {
    if (this.end === undefined && Number.isFinite(start) && Number.isFinite(end) && end >= start)
      this.add(name, { start, end })
  }

  async measure<T>(name: string, fn: () => Promise<T>): Promise<T> {
    if (this.end !== undefined) return fn()
    const span: Span = { start: this.now() }
    this.add(name, span)
    try {
      return await fn()
    } finally {
      span.end = this.end ?? this.now()
    }
  }

  finish(): NonNullable<Finding['timing']> {
    const end = (this.end ??= this.now())
    return {
      totalMs: Math.round(end - this.start),
      stages: Array.from(this.stages, ([name, spans]) => {
        // Sum the union of all intervals in this stage, including late reports.
        let last = this.start
        let total = 0
        for (const span of spans.sort((a, b) => a.start - b.start)) {
          const stop = Math.min(span.end ?? end, end)
          total += Math.max(0, stop - Math.max(last, span.start))
          last = Math.max(last, stop)
        }
        return { name, count: spans.length, durationMs: Math.round(total) }
      }),
    }
  }
}
