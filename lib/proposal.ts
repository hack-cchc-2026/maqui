import { rdiDescription } from './rdi-description'
import type { Content, Finding, Issue } from './types'

export function proposal(issue: Issue, data: Content, f: Finding) {
  return {
    ...data,
    element: issue.element || data.element,
    disciplines: data.disciplines || (f.verified && f.planDisciplines) || issue.disciplines,
    location: issue.location || data.location,
    text: issue.text,
    subject:
      !data.subject.trim() || data.subject === issue.subject ? f.subject || data.subject : data.subject,
    question: f.question || data.question,
    pending: f.pending,
    background: rdiDescription(f.summary, issue.text, f.sources),
    sources: f.sources.filter((s) => s.kind === 'used'),
  }
}
