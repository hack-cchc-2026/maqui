'use client'

import { useRef, useState, type PointerEvent } from 'react'
import { FileUp, Trash2 } from 'lucide-react'
import { labels, styles as writingStyles, type Box } from '@/lib/template'
import css from './TemplateEditor.module.css'

type Field = Box['field']
type Rect = Box['rect']
type Drag = { id: number; x: number; y: number; rect: Rect }
const required: Field[] = ['subject', 'question']
// Previous template maps remain readable, but internal investigation fields
// and retired boxes cannot be added to a new form.
const fields = (Object.keys(labels) as Field[]).filter(
  (key) => !['text', 'location', 'element', 'contract', 'contractId', 'pending'].includes(key),
)

async function preview(file: File, canvas: HTMLCanvasElement) {
  if (file.size > 16 * 1024 * 1024) return 'El PDF supera los 16 MiB.'
  const data = new Uint8Array(await file.arrayBuffer())
  if (String.fromCharCode(...data.subarray(0, 5)) !== '%PDF-') return 'Selecciona un archivo PDF.'
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'
  const task = pdfjs.getDocument({
    data,
    cMapUrl: '/pdfjs/cmaps/',
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    wasmUrl: '/pdfjs/wasm/',
    iccUrl: '/pdfjs/iccs/',
    maxImageSize: 25000000,
  })
  try {
    const pdf = await task.promise
    if (pdf.numPages !== 1) return 'La plantilla debe tener una sola página.'
    const page = await pdf.getPage(1)
    if (page.rotate !== 0) return 'Usa un PDF sin rotación de página.'
    const unit = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: 2400 / Math.max(unit.width, unit.height) })
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    await page.render({ canvas, viewport }).promise
    return ''
  } finally {
    await task.destroy()
  }
}

function point(event: PointerEvent<HTMLDivElement>) {
  const bounds = event.currentTarget.getBoundingClientRect()
  const clamp = (n: number) => Math.max(0, Math.min(1, n))
  return {
    x: clamp((event.clientX - bounds.left) / bounds.width),
    y: clamp((event.clientY - bounds.top) / bounds.height),
  }
}

function rectangle(start: Drag, event: PointerEvent<HTMLDivElement>): Rect {
  const { x, y } = point(event)
  return [Math.min(x, start.x), Math.min(y, start.y), Math.abs(x - start.x), Math.abs(y - start.y)]
}

function position([x, y, w, h]: Rect) {
  return { left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: h * 100 + '%' }
}

export function TemplateEditor({ save, busy }: { save: (form: FormData) => void; busy: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [loading, setLoading] = useState(false)
  const [file, setFile] = useState<File>()
  const [name, setName] = useState('')
  const [style, setStyle] = useState('formal')
  const [field, setField] = useState<Field>('subject')
  const [boxes, setBoxes] = useState<Box[]>([])
  const [drag, setDrag] = useState<Drag>()
  const [error, setError] = useState('')
  const current = boxes.find((box) => box.field === field)
  const missing = required.filter((key) => !boxes.some((box) => box.field === key))

  async function load(next: File) {
    setLoading(true)
    setFile(undefined)
    setBoxes([])
    setDrag(undefined)
    setField('subject')
    setError('')
    try {
      const problem = await preview(next, canvas.current!)
      if (problem) setError(problem)
      else {
        setFile(next)
        setName(next.name.replace(/\.pdf$/i, '').slice(0, 80))
      }
    } catch {
      setError('No se pudo abrir el PDF. Comprueba que sea válido y no requiera contraseña.')
    } finally {
      setLoading(false)
    }
  }

  function place(rect: Rect) {
    const [x, y, w, h] = rect
    if (w < 0.03 || h < 0.015)
      return setError('Amplía el área a un mínimo del 3 % de ancho y el 1,5 % de alto.')
    if (x + w > 1 || y + h > 1) return setError('El área debe quedar dentro de la página.')
    const conflict = boxes.find(
      ({ field: key, rect: [a, b, c, d] }) =>
        key !== field && x < a + c && a < x + w && y < b + d && b < y + h,
    )
    if (conflict)
      return setError('El área se superpone con «' + labels[conflict.field] + '». Vuelve a marcarla.')
    setError('')
    setBoxes(
      current
        ? boxes.map((box) => (box.field === field ? { field, rect } : box))
        : [...boxes, { field, rect }],
    )
    const next = missing.find((key) => key !== field)
    if (next) setField(next)
  }

  function select(key: Field) {
    setField(key)
    setDrag(undefined)
    setError('')
  }

  function submit() {
    if (!file || missing.length || !name.trim() || busy || drag) return
    const form = new FormData()
    form.set('file', file)
    form.set('name', name.trim())
    form.set('style', style)
    form.set('boxes', JSON.stringify(boxes))
    save(form)
  }

  return (
    <div className={css.editor}>
      <fieldset className={css.settings} disabled={busy || loading}>
        <label className="field">
          Plantilla PDF en blanco
          <input
            type="file"
            accept=".pdf,application/pdf"
            onChange={(event) => {
              const next = event.target.files?.[0]
              if (next) void load(next)
            }}
          />
          <span className="muted">Una página sin rotación · Hasta 16 MiB</span>
        </label>
        <label className="field">
          Nombre de la plantilla
          <input
            required
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Ej. Formato de obra"
          />
        </label>
        <label className="field">
          Estilo de redacción
          <select value={style} onChange={(event) => setStyle(event.target.value)}>
            {Object.entries(writingStyles).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </fieldset>
      <fieldset className={css.tools} disabled={!file || busy}>
        <label className="field">
          Campo que vas a ubicar
          <select value={field} onChange={(event) => select(event.target.value as Field)}>
            {fields.map((key) => (
              <option key={key} value={key}>
                {labels[key]}
                {required.includes(key) ? ' *' : ''}
              </option>
            ))}
          </select>
        </label>
        <span className="muted">
          Arrastra sobre el PDF para {current ? 'reemplazar' : 'marcar'} el área de «{labels[field]}». Evita
          superponer campos.
        </span>
        <details>
          <summary>Definir área por porcentajes</summary>
          <form
            className={css.coordinates}
            key={field + current?.rect.join(',')}
            onSubmit={(event) => {
              event.preventDefault()
              const values = new FormData(event.currentTarget)
              const value = (key: string) => Number(values.get(key)) / 100
              place([value('0'), value('1'), value('2'), value('3')])
            }}
          >
            {['Izquierda', 'Arriba', 'Ancho', 'Alto'].map((title, i) => (
              <label className="field" key={title}>
                {title} (%)
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  required
                  name={String(i)}
                  defaultValue={current ? Number((current.rect[i] * 100).toFixed(4)) : undefined}
                />
              </label>
            ))}
            <button className="secondary">Aplicar área</button>
          </form>
        </details>
        {error && (
          <strong role="alert" className={css.error}>
            {error}
          </strong>
        )}
      </fieldset>
      <div className={css.stage}>
        {!file && (
          <div role="status">
            <FileUp /> {loading ? 'Preparando la vista previa…' : 'Selecciona un PDF para ubicar los campos.'}
          </div>
        )}
        <div
          className={css.page}
          hidden={!file}
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0 || busy || drag) return
            event.currentTarget.setPointerCapture(event.pointerId)
            setDrag({ id: event.pointerId, ...point(event), rect: [0, 0, 0, 0] })
            setError('')
          }}
          onPointerMove={(event) => {
            if (drag?.id === event.pointerId) setDrag({ ...drag, rect: rectangle(drag, event) })
          }}
          onPointerUp={(event) => {
            if (drag?.id !== event.pointerId) return
            setDrag(undefined)
            place(rectangle(drag, event))
          }}
          onLostPointerCapture={(event) => {
            if (drag?.id === event.pointerId) setDrag(undefined)
          }}
        >
          <canvas ref={canvas} aria-label="Vista previa de la plantilla" />
          {boxes.map(({ field: key, rect }, i) => (
            <div
              key={key}
              className={css.area}
              data-selected={key === field}
              style={position(rect)}
              title={labels[key]}
            >
              <span>
                {i + 1}
                <b> · {labels[key]}</b>
              </span>
            </div>
          ))}
          {drag && <div className={css.draft} style={position(drag.rect)} />}
        </div>
      </div>
      <fieldset className={css.finish} disabled={busy}>
        <span role="status">
          {missing.length
            ? '* Falta ubicar ' + missing.map((key) => labels[key]).join(' y ') + '.'
            : 'Campos obligatorios completos.'}
        </span>
        {boxes.length > 0 && (
          <ol>
            {boxes.map(({ field: key }, i) => (
              <li key={key}>
                <button type="button" aria-pressed={field === key} onClick={() => select(key)}>
                  {i + 1} · {labels[key]}
                </button>
                <button
                  type="button"
                  className="icon"
                  aria-label={'Eliminar ' + labels[key]}
                  onClick={() => {
                    select(key)
                    setBoxes(boxes.filter((box) => box.field !== key))
                  }}
                >
                  <Trash2 />
                </button>
              </li>
            ))}
          </ol>
        )}
        <span className="muted">
          Se aplicará a las nuevas RDI. Se anexará la ficha completa con las firmas.
        </span>
        <button
          type="button"
          className="primary"
          disabled={!file || !!missing.length || !name.trim() || !!drag}
          onClick={submit}
        >
          {busy ? 'Guardando…' : 'Guardar plantilla'}
        </button>
      </fieldset>
    </div>
  )
}
