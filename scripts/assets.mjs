import { cpSync, mkdirSync } from 'node:fs'
mkdirSync('public/pdfjs', { recursive: true })
for (const folder of ['cmaps', 'wasm', 'standard_fonts', 'iccs', 'LICENSE']) {
  cpSync('node_modules/pdfjs-dist/' + folder, 'public/pdfjs/' + folder, { recursive: true })
}
cpSync('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', 'public/pdf.worker.min.mjs')
