import { useEffect, useRef, useState } from 'react'
import { GlobalWorkerOptions, getDocument, type PDFDocumentLoadingTask, type PDFDocumentProxy } from 'pdfjs-dist'
import PdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker'
import './ProtectedPdfViewer.css'

// Vite bündelt den Worker als eigene .js-Datei (die Deploy-Prüfung erlaubt nur .js, .css, .svg).
// Ein Worker für alle geöffneten PDFs, erst beim ersten Öffnen der Ansicht erzeugt.
GlobalWorkerOptions.workerPort ??= new PdfWorker()

/**
 * Geschützte Ansicht für Archiv-PDFs (Nutzerentscheidung vom 13.12.2026): Konten mit dem Recht
 * „Abiturarchiv“, die keine Admins sind, sehen die Seiten nur als Bilder mit eingebranntem
 * Wasserzeichen. Es gibt keinen Download-, Druck- oder Link-Knopf; Drucken, Speichern und
 * Kontextmenü werden abgefangen, und beim Verlassen des Fensters wird die Ansicht unscharf.
 * Das schreckt ab, verhindert aber weder Bildschirmfotos noch das Abgreifen der Datei mit
 * Entwicklerwerkzeugen; das Wasserzeichen macht Weitergaben dem Konto zuordenbar.
 */
export interface ProtectedPdfViewerProps {
  title: string
  /** Lädt die PDF-Datei (privater Speicher, nur mit Recht „Abiturarchiv“). */
  load: () => Promise<Blob>
  /** Text des Wasserzeichens, z. B. „Lena Krüger · lena.k · 13.12.2026“. */
  watermark: string
  onClose: () => void
}

const zoomSteps = [0.75, 1, 1.25, 1.5, 2]
const maxPageWidth = 900

export default function ProtectedPdfViewer({ title, load, watermark, onClose }: ProtectedPdfViewerProps) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [paused, setPaused] = useState(false)
  const [width, setWidth] = useState(0)
  const scrollRef = useRef<HTMLDivElement>(null)
  const pagesRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  // PDF laden; die Datei bleibt nur im Speicher dieser Ansicht.
  useEffect(() => {
    let cancelled = false
    let task: PDFDocumentLoadingTask | null = null
    load()
      .then((blob) => blob.arrayBuffer())
      .then((data) => {
        if (cancelled) return null
        task = getDocument({ data: new Uint8Array(data) })
        return task.promise
      })
      .then((loaded) => { if (loaded && !cancelled) setPdf(loaded) })
      .catch(() => { if (!cancelled) setError('Das PDF konnte nicht geladen werden. Ist es im Archivspeicher hochgeladen?') })
    return () => {
      cancelled = true
      void task?.destroy()
    }
  }, [load])

  // Verfügbare Breite messen (Fenstergröße, Drehen des Handys).
  useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    const measure = () => setWidth(Math.min(element.clientWidth - 32, maxPageWidth))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // Seiten nacheinander als Bilder zeichnen; bei neuem Zoom oder neuer Breite von vorn.
  useEffect(() => {
    const container = pagesRef.current
    if (!pdf || !container || width <= 0) return
    let cancelled = false
    container.replaceChildren()
    const cssWidth = Math.round(width * zoom)
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    void (async () => {
      for (let number = 1; number <= pdf.numPages && !cancelled; number++) {
        const page = await pdf.getPage(number)
        if (cancelled) return
        const base = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({ scale: (cssWidth / base.width) * ratio })
        const canvas = document.createElement('canvas')
        canvas.width = Math.floor(viewport.width)
        canvas.height = Math.floor(viewport.height)
        canvas.style.width = `${cssWidth}px`
        canvas.setAttribute('aria-label', `Seite ${number} von ${pdf.numPages}`)
        canvas.draggable = false
        container.append(canvas)
        await page.render({ canvas, viewport }).promise
        if (cancelled) return
        drawWatermark(canvas, watermark)
        page.cleanup()
      }
    })().catch(() => { if (!cancelled) setError('Eine Seite konnte nicht angezeigt werden.') })
    return () => { cancelled = true }
  }, [pdf, width, zoom, watermark])

  // Abschrecken: Drucken, Speichern, Kontextmenü; unscharf, sobald das Fenster den Fokus verliert.
  useEffect(() => {
    const root = document.documentElement
    root.classList.add('pdf-protected-open')
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { closeRef.current(); return }
      const key = event.key.toLowerCase()
      if ((event.ctrlKey || event.metaKey) && (key === 'p' || key === 's')) {
        event.preventDefault()
        event.stopPropagation()
      }
      if (event.key === 'PrintScreen') {
        setPaused(true)
        void navigator.clipboard?.writeText('').catch(() => undefined)
      }
    }
    const onBlur = () => setPaused(true)
    const onFocus = () => setPaused(false)
    const onVisibility = () => { if (document.visibilityState !== 'visible') setPaused(true) }
    const onBeforePrint = () => setPaused(true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKey, true)
    window.addEventListener('blur', onBlur)
    window.addEventListener('focus', onFocus)
    window.addEventListener('beforeprint', onBeforePrint)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      root.classList.remove('pdf-protected-open')
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKey, true)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('beforeprint', onBeforePrint)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  const zoomIndex = zoomSteps.indexOf(zoom)

  return <div className="pdf-protected" role="dialog" aria-modal="true" aria-label={title} onContextMenu={(event) => event.preventDefault()}>
    <div className="pdf-protected-bar">
      <strong>{title}</strong>
      <div className="pdf-protected-tools">
        <button type="button" aria-label="Verkleinern" disabled={zoomIndex <= 0} onClick={() => setZoom(zoomSteps[zoomIndex - 1])}>−</button>
        <span>{Math.round(zoom * 100)} %</span>
        <button type="button" aria-label="Vergrößern" disabled={zoomIndex >= zoomSteps.length - 1} onClick={() => setZoom(zoomSteps[zoomIndex + 1])}>+</button>
        <button type="button" className="pdf-protected-close" onClick={onClose}>Schließen</button>
      </div>
    </div>
    <div ref={scrollRef} className={`pdf-protected-scroll ${paused ? 'is-paused' : ''}`}>
      {error && <p className="account-message is-error" role="alert">{error}</p>}
      {!pdf && !error && <p className="pdf-protected-loading">PDF wird geladen …</p>}
      <div ref={pagesRef} className="pdf-protected-pages"/>
    </div>
    {paused && <button type="button" className="pdf-protected-pause" onClick={() => setPaused(false)}>
      Ansicht pausiert. Zum Fortsetzen hier tippen oder klicken.
    </button>}
    <p className="pdf-protected-note">Nur zur Ansicht. Herunterladen und Weitergeben sind nicht erlaubt; jede Seite trägt deinen Namen.</p>
  </div>
}

/** Wasserzeichen schräg und mehrfach in die Seite zeichnen, damit es Teil des Bildes ist. */
function drawWatermark(canvas: HTMLCanvasElement, text: string) {
  const context = canvas.getContext('2d')
  if (!context) return
  const size = Math.max(12, Math.round(canvas.width / 34))
  context.save()
  context.font = `600 ${size}px Inter, "Segoe UI", Arial, sans-serif`
  context.fillStyle = 'rgba(110, 120, 130, 0.22)'
  context.textAlign = 'center'
  context.translate(canvas.width / 2, canvas.height / 2)
  context.rotate(-Math.PI / 6)
  const stepY = size * 6
  const stepX = context.measureText(text).width + size * 4
  const reach = Math.hypot(canvas.width, canvas.height)
  for (let y = -reach / 2; y <= reach / 2; y += stepY) {
    const offset = (Math.round(y / stepY) % 2) * (stepX / 2)
    for (let x = -reach / 2; x <= reach / 2; x += stepX) context.fillText(text, x + offset, y)
  }
  context.restore()
}
