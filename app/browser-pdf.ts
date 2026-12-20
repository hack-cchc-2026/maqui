import { MAX_IMAGE_PIXELS } from '../lib/document-limits'

// El visor, las miniaturas y las cargas usan el mismo worker y recursos locales.
// Cada vista mantiene su propia tarea para poder cancelarla al desmontarse.
export function openPdf(
  pdfjs: typeof import('pdfjs-dist'),
  data: ArrayBuffer | Uint8Array,
  options: { stopAtErrors?: boolean } = {},
) {
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'
  return pdfjs.getDocument({
    data,
    cMapUrl: '/pdfjs/cmaps/',
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    wasmUrl: '/pdfjs/wasm/',
    iccUrl: '/pdfjs/iccs/',
    maxImageSize: MAX_IMAGE_PIXELS,
    ...options,
  })
}
