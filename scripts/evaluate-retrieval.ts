// Local evaluation only. Never send the answer key to the model.
import { readFile } from 'node:fs/promises'
import { indexPdf, searchPages } from '../server/document-index'
import { split } from '../server/topics'

async function evaluate() {
  const [pdf, bank, expected] = process.argv.slice(2)
  if (!expected) throw Error('Uso: tsx scripts/evaluate-retrieval.ts archivo.pdf relatos.txt paginas.json')
  const pages = await indexPdf(await readFile(pdf))
  const cases = (await readFile(bank, 'utf8'))
    .split(/\r?\n/)
    .filter((l) => /^\d+\s+/.test(l))
    .map((l) => l.replace(/^\d+\s+/, ''))
  const answers: number[][] = JSON.parse(await readFile(expected, 'utf8'))
  if (!pages.length || cases.length !== answers.length || !cases.length)
    throw Error('Verifica el PDF y la cantidad de casos.')
  let scored = 0,
    found = 0
  for (const [i, query] of cases.entries()) {
    const required = answers[i]
    const top = searchPages(pages, query, 10).map((r) => r.page)
    const single = split(query).length === 1
    if (required.length) scored++
    const ok = required.length && required.every((p) => top.includes(p))
    if (ok && single) found++
    console.log(
      i + 1,
      single ? 'un caso' : 'dividido',
      required.length ? (ok ? 'encontrada' : 'revisar') : 'sin referencia en este PDF',
      required.map((p) => (top.includes(p) ? top.indexOf(p) + 1 : '-')),
    )
  }
  console.log('Cobertura entre las diez candidatas', found, '/', scored)
}
void evaluate()
