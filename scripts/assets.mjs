import { cpSync, mkdirSync } from 'node:fs'
mkdirSync('public/pdfjs', { recursive: true })
for (const folder of ['cmaps', 'wasm', 'standard_fonts', 'iccs', 'LICENSE']) {
  cpSync('node_modules/pdfjs-dist/' + folder, 'public/pdfjs/' + folder, { recursive: true })
}
cpSync('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', 'public/pdf.worker.min.mjs')

// El OCR de las portadas se ejecuta en el navegador sin descargar recursos de un CDN.
mkdirSync('public/ocr', { recursive: true })
for (const file of ['worker.min.js', 'worker.min.js.LICENSE.txt'])
  cpSync('node_modules/tesseract.js/dist/' + file, 'public/ocr/' + file)
for (const simd of ['', '-simd', '-relaxedsimd']) {
  const file = 'tesseract-core' + simd + '-lstm.wasm.js'
  cpSync('node_modules/tesseract.js-core/' + file, 'public/ocr/' + file)
}
cpSync('node_modules/tesseract.js-core/LICENSE', 'public/ocr/LICENSE')
cpSync(
  'node_modules/@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz',
  'public/ocr/spa.traineddata.gz',
)
