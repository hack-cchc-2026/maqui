import type { Content, Finding, Issue } from '@/lib/types'

export function proposal(issue: Issue, data: Content, f: Finding) {
  return {
    ...data,
    element: issue.element || data.element,
    disciplines: issue.disciplines || data.disciplines,
    location: issue.location || data.location,
    text: issue.text,
    subject:
      !data.subject.trim() || data.subject === issue.subject ? f.subject || data.subject : data.subject,
    question: f.question || data.question,
    pending: f.pending,
    background: f.summary,
    sources: f.sources.filter((s) => s.kind === 'used'),
  }
}
