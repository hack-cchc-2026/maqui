'use client'

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Crop as CropIcon,
  ExternalLink,
  Eye,
  EyeOff,
  Minus,
  Plus,
  RefreshCw,
  ScanSearch,
  X,
} from 'lucide-react'
import type { PDFDocumentProxy, PDFDocumentLoadingTask, RenderTask } from 'pdfjs-dist'
import type { Raster } from '../lib/raster'
import { requestPage, paintRaster } from './raster'
import type { Crop, Rect } from '@/lib/types'
import styles from './Viewer.module.css'

export type ViewerItem = {
  url: string
  label: string
  page: number
  rect?: Rect
  focusDetail?: boolean
  marks?: Rect[]
  docId?: string
  criterion?: string
}
type CropHandler = (crop: Crop) => void
type Props = { items: ViewerItem[]; onCrop?: CropHandler }
type Point = [number, number]
const clamp = (n: number, min = 0, max = 1) => Math.max(min, Math.min(max, n))

function spot(e: PointerEvent<HTMLDivElement>): Point {
  const frame = e.currentTarget.getBoundingClientRect()
  return [clamp((e.clientX - frame.x) / frame.width), clamp((e.clientY - frame.y) / frame.height)]
}
function between([x, y]: Point, [a, b]: Point): Rect {
  return [Math.min(x, a), Math.min(y, b), Math.abs(x - a), Math.abs(y - b)]
}
function Mark({ area, human = false }: { area: Rect; human?: boolean }) {
  const [x, y, w, h] = area
  return (
    <div
      className={human ? styles.selection : styles.evidence}
      style={{ left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: h * 100 + '%' }}
    />
  )
}

function Sheet({
  doc,
  item,
  page,
  onCrop,
  fail,
}: {
  doc: PDFDocumentProxy | Raster
  item: ViewerItem
  page: number
  onCrop?: CropHandler
  fail: () => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const drag = useRef<Point | null>(null)
  const [zoom, setZoom] = useState(100)
  const [show, setShow] = useState(true)
  const [ready, setReady] = useState(false)
  const [pick, setPick] = useState(false)
  const [manual, setManual] = useState<Rect>()
  const cited = item.page === page ? item.rect : undefined
  const area = manual ?? cited
  const valid = manual && manual[2] >= 0.005 && manual[3] >= 0.005
  useEffect(() => {
    const controller = new AbortController()
    let cancelled = false
    let task: RenderTask | undefined
    void (async () => {
      if ('image' in doc) {
        await paintRaster(canvas.current!, doc.image, controller.signal)
        if (!cancelled) setReady(true)
        return
      }
      const pdfPage = await doc.getPage(page)
      if (cancelled) return
      const node = canvas.current!
      const unit = pdfPage.getViewport({ scale: 1 })
      // Una sola rasterización por página evita perder el punto de lectura al ampliar.
      const viewport = pdfPage.getViewport({ scale: 3000 / Math.max(unit.width, unit.height) })
      node.width = Math.ceil(viewport.width)
      node.height = Math.ceil(viewport.height)
      task = pdfPage.render({ canvas: node, viewport })
      await task.promise
      if (!cancelled) setReady(true)
    })().catch(() => {
      if (!cancelled) fail()
    })
    return () => {
      cancelled = true
      controller.abort()
      task?.cancel()
    }
  }, [doc, page, fail])

  function scale(to: number, center?: Point) {
    const panel = scroller.current!
    const paper = surface.current!
    const [x, y] = center ?? [
      (panel.scrollLeft + panel.clientWidth / 2) / paper.clientWidth,
      (panel.scrollTop + panel.clientHeight / 2) / paper.clientHeight,
    ]
    setZoom(to)
    requestAnimationFrame(() => {
      if (!paper.isConnected) return
      panel.scrollLeft = x * paper.clientWidth - panel.clientWidth / 2
      panel.scrollTop = y * paper.clientHeight - panel.clientHeight / 2
    })
  }
  // Fit once after layout. Manual zoom and scrolling must remain under user control.
  const fitInitial = useEffectEvent((rect: Rect) => fitRegion(rect))
  const initialFit = useRef(false)
  useEffect(() => {
    if (!ready || !item.focusDetail || !cited || initialFit.current) return
    const frame = requestAnimationFrame(() => {
      if (!scroller.current || !surface.current) return
      initialFit.current = true
      fitInitial(cited)
    })
    return () => cancelAnimationFrame(frame)
  }, [ready, item.focusDetail, cited])
  function toggleCrop() {
    drag.current = null
    setPick(!pick)
    setManual(undefined)
    setShow(true)
    if (!pick) surface.current?.focus({ preventScroll: true })
  }
  function pointerDown(e: PointerEvent<HTMLDivElement>) {
    if (!pick || !e.isPrimary || e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = spot(e)
    setManual(undefined)
  }
  function pointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!drag.current || !e.isPrimary) return
    setManual(between(drag.current, spot(e)))
  }
  function pointerUp(e: PointerEvent<HTMLDivElement>) {
    if (!drag.current || !e.isPrimary) return
    const region = between(drag.current, spot(e))
    setManual(region[2] >= 0.005 && region[3] >= 0.005 ? region : undefined)
    drag.current = null
  }
  function keyboard(e: KeyboardEvent<HTMLDivElement>) {
    if (!pick || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
    e.preventDefault()
    const dx = e.key === 'ArrowRight' ? 0.02 : e.key === 'ArrowLeft' ? -0.02 : 0
    const dy = e.key === 'ArrowDown' ? 0.02 : e.key === 'ArrowUp' ? -0.02 : 0
    const [x, y, w, h] = manual ?? cited ?? [0.25, 0.3, 0.5, 0.4]
    setManual(
      e.shiftKey
        ? [x, y, clamp(w + dx, 0.01, 1 - x), clamp(h + dy, 0.01, 1 - y)]
        : [clamp(x + dx, 0, 1 - w), clamp(y + dy, 0, 1 - h), w, h],
    )
  }
  function fitRegion([x, y, w, h]: Rect) {
    const panel = scroller.current!
    const paper = surface.current!
    const fitWidth = 100 / w
    const fitHeight = (zoom * panel.clientHeight) / (h * paper.clientHeight)
    scale(clamp(Math.round(Math.min(fitWidth, fitHeight) * 0.9), 100, 500), [x + w / 2, y + h / 2])
  }
  return (
    <>
      <div className={styles.tools}>
        <button
          type="button"
          aria-label="Alejar"
          title="Alejar"
          disabled={!ready || zoom === 75}
          onClick={() => scale(Math.max(75, zoom - 25))}
        >
          <Minus />
        </button>
        <button
          type="button"
          aria-label="Ajustar al ancho"
          title="Ajustar al ancho"
          className={styles.zoom}
          disabled={!ready}
          onClick={() => scale(100, [0.5, 0])}
        >
          {zoom}%
        </button>
        <button
          type="button"
          aria-label="Acercar"
          title="Acercar"
          disabled={!ready || zoom === 500}
          onClick={() => scale(Math.min(500, zoom + 25))}
        >
          <Plus />
        </button>
        <span className={styles.space} />
        {area && (
          <button
            type="button"
            aria-label="Ampliar zona"
            title="Ampliar zona"
            disabled={!ready}
            onClick={() => fitRegion(area)}
          >
            <ScanSearch />
          </button>
        )}
        {area && !pick && (
          <button
            type="button"
            aria-label={show ? 'Ocultar marcas' : 'Mostrar marcas'}
            title={show ? 'Ocultar marcas' : 'Mostrar marcas'}
            onClick={() => setShow(!show)}
          >
            {show ? <EyeOff /> : <Eye />}
          </button>
        )}
        {item.docId && (
          <button
            type="button"
            aria-label={pick ? 'Cancelar recorte' : 'Recortar zona'}
            title={pick ? 'Cancelar recorte' : 'Recortar zona'}
            disabled={!ready}
            aria-pressed={pick}
            onClick={toggleCrop}
          >
            {pick ? <X /> : <CropIcon />}
          </button>
        )}
        <a
          href={item.url + '#page=' + page}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Abrir PDF original"
          title="Abrir PDF original"
        >
          <ExternalLink />
        </a>
      </div>
      {!ready && (
        <p className={styles.note} role="status">
          Dibujando página {page}…
        </p>
      )}
      <div
        className={styles.scroller}
        ref={scroller}
        hidden={!ready}
        tabIndex={0}
        aria-label={'Lectura de ' + item.label}
      >
        <div
          ref={surface}
          role="group"
          aria-label={pick ? 'Seleccionar región de la página' : 'Página ' + page}
          tabIndex={pick ? 0 : -1}
          className={styles.surface}
          style={{
            width: zoom + '%',
            touchAction: pick ? 'none' : 'auto',
            cursor: pick ? 'crosshair' : 'auto',
          }}
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={pointerUp}
          onKeyDown={keyboard}
          onPointerCancel={() => {
            drag.current = null
            setManual(undefined)
          }}
        >
          <canvas ref={canvas} aria-label={item.label + ', página ' + page} />
          {'image' in doc && doc.detail && cited && (
            <div
              aria-hidden
              style={{
                pointerEvents: 'none',
                position: 'absolute',
                left: cited[0] * 100 + '%',
                top: cited[1] * 100 + '%',
                width: cited[2] * 100 + '%',
                height: cited[3] * 100 + '%',
                backgroundImage: 'url("' + doc.detail + '")',
                backgroundSize: '100% 100%',
              }}
            />
          )}
          {show && cited && !manual && <Mark area={cited} />}
          {show &&
            cited &&
            !manual &&
            item.marks?.map(([x, y, w, h], i) => (
              <div
                key={i}
                aria-hidden
                className={styles.callout}
                style={{
                  left: 100 * (cited[0] + x * cited[2]) + '%',
                  top: 100 * (cited[1] + y * cited[3]) + '%',
                  width: 100 * w * cited[2] + '%',
                  height: 100 * h * cited[3] + '%',
                }}
              />
            ))}
          {show && manual && <Mark area={manual} human />}
        </div>
      </div>
      {(pick || valid) && (
        <div className={styles.instructions}>
          {valid ? (
            <>
              <strong>Selección manual</strong>
              <div>
                {pick ? (
                  <button
                    type="button"
                    onClick={() => {
                      setPick(false)
                      fitRegion(manual)
                    }}
                  >
                    Ampliar
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setManual(undefined)
                      scale(100, [0.5, 0])
                    }}
                  >
                    Quitar
                  </button>
                )}
                {onCrop && item.docId && (
                  <button
                    type="button"
                    className={styles.use}
                    onClick={() => onCrop({ docId: item.docId!, page, rect: manual })}
                  >
                    Usar recorte
                  </button>
                )}
              </div>
            </>
          ) : (
            <span>
              Arrastra para seleccionar. Usa flechas para mover y Mayús + flechas para ajustar el tamaño.
            </span>
          )}
        </div>
      )}
    </>
  )
}

function Pane({ item, onCrop }: { item: ViewerItem; onCrop?: CropHandler }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | Raster>()
  const [page, setPage] = useState(item.page)
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let task: PDFDocumentLoadingTask | undefined
    void (async () => {
      const res = await requestPage(
        item.url,
        controller.signal,
        item.page,
        item.focusDetail && !attempt ? item.rect : undefined,
        true,
      )
      if (!res.ok) {
        const message = (await res.json().catch(() => null))?.error
        if (!controller.signal.aborted)
          setError(
            typeof message === 'string'
              ? message
              : 'El servidor no pudo entregar el archivo (HTTP ' + res.status + ').',
          )
        return
      }
      if (res.headers.get('content-type')?.includes('application/json')) {
        const image: Raster = await res.json()
        if (!controller.signal.aborted) setDoc(image)
        return
      }
      const [pdfjs, data] = await Promise.all([import('pdfjs-dist'), res.arrayBuffer()])
      if (controller.signal.aborted) return
      pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'
      task = pdfjs.getDocument({
        data,
        cMapUrl: '/pdfjs/cmaps/',
        standardFontDataUrl: '/pdfjs/standard_fonts/',
        wasmUrl: '/pdfjs/wasm/',
        iccUrl: '/pdfjs/iccs/',
        maxImageSize: 25000000,
        stopAtErrors: true,
      })
      const loaded = await task.promise
      if (!controller.signal.aborted) setDoc(loaded)
    })().catch((e: unknown) => {
      if (controller.signal.aborted) return
      setError(
        e instanceof Error && e.name === 'PasswordException'
          ? 'El archivo está protegido con contraseña.'
          : task
            ? 'No fue posible interpretar este PDF. Verifica la copia original.'
            : 'No se pudo descargar el PDF o cargar el visor. Comprueba la conexión al servidor.',
      )
    })
    return () => {
      controller.abort()
      void task?.destroy().catch(() => {})
    }
  }, [item.url, item.page, item.focusDetail, item.rect, attempt])
  const fail = useCallback(
    () => setError('No se pudo dibujar la página solicitada. Verifica el número y la revisión.'),
    [],
  )
  return (
    <>
      <div className={styles.title}>
        <strong>{item.label}</strong>
        <div className={styles.pager}>
          {doc && doc.numPages > 1 && (
            <button
              type="button"
              aria-label="Página anterior"
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft />
            </button>
          )}
          <span>
            Pág. {page}
            {doc && ' / ' + doc.numPages}
          </span>
          {doc && doc.numPages > 1 && (
            <button
              type="button"
              aria-label="Página siguiente"
              disabled={page === doc.numPages}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight />
            </button>
          )}
        </div>
      </div>
      {item.criterion && (
        <div className={styles.criterion}>
          {item.page === page ? item.criterion : 'La evidencia corresponde a la página ' + item.page + '.'}
        </div>
      )}
      {error ? (
        <div className={styles.error} role="alert">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => {
              setError('')
              setDoc(undefined)
              retry((a) => a + 1)
            }}
          >
            <RefreshCw /> Reintentar
          </button>
          <a href={item.url} target="_blank" rel="noopener noreferrer">
            Abrir original <ExternalLink />
          </a>
        </div>
      ) : doc ? (
        <Sheet key={page} doc={doc} item={item} page={page} onCrop={onCrop} fail={fail} />
      ) : (
        <p className={styles.note} role="status">
          Abriendo PDF…
        </p>
      )}
    </>
  )
}

export default function Viewer({ items, onCrop }: Props) {
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(false)
  useEffect(() => {
    if (items.length < 2) return
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width > 660))
    observer.observe(root.current!)
    return () => observer.disconnect()
  }, [items.length])
  return (
    <div className={styles.viewer} ref={root}>
      {items.length > 1 && (
        <div className={styles.tabs}>
          {items.map((item, i) => (
            <button
              type="button"
              key={item.url + '#' + i}
              aria-pressed={i === active}
              onClick={() => setActive(i)}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
      <div className={styles.pages}>
        {items.map((item, i) => (
          <section
            key={item.url + '#' + item.page + '#' + i}
            className={styles.pane}
            aria-label={item.label}
            data-hidden={items.length > 1 && active !== i}
          >
            {(wide || active === i) && <Pane item={item} onCrop={onCrop} />}
          </section>
        ))}
      </div>
    </div>
  )
}
