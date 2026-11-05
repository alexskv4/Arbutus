import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { wheelZoom } from '../camera'
import { messageOf } from '../errors'
import {
  emptyPage,
  INK,
  makeStroke,
  outline,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  PAPERS,
  parseInk,
  rulesOf,
  serializeInk,
  type Paper,
  touches,
  type InkPage
} from '../ink'
import { useAutosave } from '../useAutosave'

// The Ink API (Chromium on Windows): the system draws the newest bit of a stroke
// straight from the pen, ahead of the page's next frame, so the line never trails
// behind the pen tip.
interface InkPresenter {
  updateInkTrailStartPoint: (
    event: PointerEvent,
    style: { color: string; diameter: number }
  ) => void
}
declare global {
  interface Navigator {
    ink?: { requestPresenter: (options: { presentationArea: Element }) => Promise<InkPresenter> }
  }
}

const COLORS = [INK, '#3b7dd8', '#d64545', '#2f9e5f']
// Pen widths at full pressure, in page units.
const SIZES = [2, 3.5, 6]
const ERASER_RADIUS = 8
// A touch this soon after the pen was near the screen is the hand resting on it.
const PALM_MS = 500
const HISTORY_LIMIT = 100
// Which pen you were using is a preference, not part of the note.
const TOOLS_KEY = 'ink-tools'

// The page always waiting after the last one with anything on it. Never changed.
const BLANK = emptyPage()

type Gesture =
  | {
      kind: 'draw'
      id: number
      page: number
      points: number[][]
      color: string
      // The colour as the screen draws it (the theme's, for INK).
      shown: string
      size: number
      simulated: boolean
    }
  // Where the eraser last was, on screen.
  | { kind: 'erase'; id: number; x: number; y: number; recorded: boolean }
  | { kind: 'scroll'; id: number; x: number; y: number; time: number; vx: number; vy: number }
  // Two fingers: `id` and `other`. The spot on the page that was between them stays
  // between them, however they spread or move.
  | { kind: 'pinch'; id: number; other: number; distance: number; zoom: number; anchor: Anchor }

// A spot on a page, in page units.
interface Anchor {
  page: number
  x: number
  y: number
}

// How far the pages zoom, from fitting the window (1).
const ZOOM_MIN = 0.5
const ZOOM_MAX = 5

interface Tools {
  tool: 'pen' | 'eraser'
  color: string
  size: number
}

function loadTools(): Tools {
  try {
    const saved = JSON.parse(localStorage.getItem(TOOLS_KEY) ?? '{}')
    return {
      tool: saved.tool === 'eraser' ? 'eraser' : 'pen',
      color: COLORS.includes(saved.color) ? saved.color : INK,
      size: SIZES.includes(saved.size) ? saved.size : SIZES[0]
    }
  } catch {
    return { tool: 'pen', color: INK, size: SIZES[0] }
  }
}

// The paper new handwritten notes get: whichever was picked last.
const PAPER_KEY = 'ink-paper'

function loadPaper(): Paper {
  try {
    const saved = localStorage.getItem(PAPER_KEY)
    return PAPERS.find((paper) => paper === saved) ?? 'grid'
  } catch {
    return 'grid'
  }
}

const PAPER_NAMES: Record<Paper, string> = {
  plain: 'Plain',
  lined: 'Lined',
  grid: 'Grid',
  dotted: 'Dotted'
}

// A small picture of each paper, for the picker.
function PaperIcon({ paper }: { paper: Paper }): React.JSX.Element {
  return (
    <svg className="ink-paper-icon" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="1.5" y="1.5" width="13" height="13" rx="1.5" />
      {paper === 'lined' && <path d="M4 6H12M4 9H12M4 12H12" />}
      {paper === 'grid' && <path d="M6 1.5V14.5M10 1.5V14.5M1.5 6H14.5M1.5 10H14.5" />}
      {paper === 'dotted' && (
        <path className="dots" d="M5 5h0M8 5h0M11 5h0M5 8h0M8 8h0M11 8h0M5 11h0M8 11h0M11 11h0" />
      )}
    </svg>
  )
}

// How wide perfect-freehand draws a pen of `size` at `pressure` (ink.ts's thinning).
const widthAt = (size: number, pressure: number): number => size * (1 - 1.2 * (0.5 - pressure))

interface InkEditorProps {
  path: string
  initialContent: string
}

// A handwritten note: pages to write on with a pen (or mouse). Fingers scroll.
// Render with key={path}, as NoteEditor.
function InkEditor({ path, initialContent }: InkEditorProps): React.JSX.Element {
  const [read] = useState(() => {
    try {
      return { ...parseInk(initialContent), error: null }
    } catch (error) {
      return { pages: [emptyPage()], paper: null, error: messageOf(error) }
    }
  })
  const [pages, setPages] = useState(read.pages)
  // The pages as of the last change, for the pointer handlers between renders.
  const latest = useRef(pages)
  const autosave = useAutosave(path)

  // A note just planted has none yet: it gets the paper picked last time.
  const [paper, setPaper] = useState<Paper>(() => read.paper ?? loadPaper())
  const paperNow = useRef(paper)
  const save = (next: InkPage[]): void => autosave(serializeInk(next, paperNow.current))
  const [paperOpen, setPaperOpen] = useState(false)
  const choosePaper = (next: Paper): void => {
    setPaperOpen(false)
    paperNow.current = next
    setPaper(next)
    save(latest.current)
    try {
      localStorage.setItem(PAPER_KEY, next)
    } catch {
      // Not remembered for next time; this note has it anyway.
    }
  }

  // Closes the paper picker on a press anywhere else, or Escape.
  const paperPicker = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!paperOpen) return
    const onPointerDown = (event: PointerEvent): void => {
      if (!paperPicker.current?.contains(event.target as Node)) setPaperOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setPaperOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [paperOpen])

  const [tools, setTools] = useState(loadTools)
  useEffect(() => {
    try {
      localStorage.setItem(TOOLS_KEY, JSON.stringify(tools))
    } catch {
      // Not saved; it's only which pen was picked.
    }
  }, [tools])

  const history = useRef<{ undo: InkPage[][]; redo: InkPage[][] }>({ undo: [], redo: [] })
  const [canTravel, setCanTravel] = useState({ undo: false, redo: false })
  const showTravel = (): void =>
    setCanTravel({ undo: history.current.undo.length > 0, redo: history.current.redo.length > 0 })

  // Shows and saves `next`. `record` makes it an undo step of its own.
  const change = (next: InkPage[], record = true): void => {
    if (record) {
      history.current.undo.push(latest.current)
      if (history.current.undo.length > HISTORY_LIMIT) history.current.undo.shift()
      history.current.redo = []
    }
    latest.current = next
    // Drawn now, so the finished stroke replaces the live one in the same frame.
    flushSync(() => {
      setPages(next)
      showTravel()
    })
    save(next)
  }

  const travel = (from: 'undo' | 'redo'): void => {
    const to = from === 'undo' ? 'redo' : 'undo'
    const back = history.current[from].pop()
    if (!back) return
    history.current[to].push(latest.current)
    latest.current = back
    setPages(back)
    showTravel()
    save(back)
  }
  const travelRef = useRef(travel)
  useEffect(() => {
    travelRef.current = travel
  })

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.defaultPrevented) return
      const key = event.key.toLowerCase()
      if (key !== 'z' && key !== 'y') return
      event.preventDefault()
      travelRef.current(key === 'y' || event.shiftKey ? 'redo' : 'undo')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const root = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const pageEls = useRef<(SVGSVGElement | null)[]>([])
  const setPageEl = useCallback((index: number, el: SVGSVGElement | null) => {
    pageEls.current[index] = el
  }, [])

  // The stroke being drawn goes on this canvas, over the pages, until the pen lifts.
  // Desynchronized: it skips the browser's usual compositing, a frame sooner.
  const live = useRef<HTMLCanvasElement>(null)
  const context = useRef<CanvasRenderingContext2D | null>(null)
  const presenter = useRef<InkPresenter | null>(null)
  useEffect(() => {
    const canvas = live.current
    const box = root.current
    if (!canvas || !box) return
    context.current = canvas.getContext('2d', { desynchronized: true })
    navigator.ink
      ?.requestPresenter({ presentationArea: canvas })
      .then((found) => (presenter.current = found))
      .catch(() => {
        // No Ink API here: the canvas alone draws the stroke.
      })
    const fit = new ResizeObserver(() => {
      canvas.width = Math.round(box.clientWidth * devicePixelRatio)
      canvas.height = Math.round(box.clientHeight * devicePixelRatio)
    })
    fit.observe(box)
    return () => fit.disconnect()
  }, [])

  const gesture = useRef<Gesture | null>(null)
  // When the pen was last near the screen, hovering or down.
  const penAt = useRef(-Infinity)
  // Where each finger on the pages is, by pointer.
  const fingers = useRef(new Map<number, { x: number; y: number }>())
  const fling = useRef(0)
  const stopFling = (): void => cancelAnimationFrame(fling.current)
  useEffect(() => stopFling, [])

  // Where (clientX, clientY) is on page `index`, in page units.
  const onPage = (index: number, clientX: number, clientY: number): number[] | null => {
    const rect = pageEls.current[index]?.getBoundingClientRect()
    if (!rect) return null
    const scale = PAGE_WIDTH / rect.width
    return [(clientX - rect.left) * scale, (clientY - rect.top) * scale]
  }

  // How big the pages are: 1 fits them to the window. Not saved with the note.
  const [zoom, setZoom] = useState(1)
  const zoomNow = useRef(zoom)

  // The spot on a page at (clientX, clientY): on the page there, or failing that
  // (between pages), the next one down.
  const anchorAt = (clientX: number, clientY: number): Anchor | null => {
    const els = pageEls.current
    let page = els.findIndex((el) => el && el.getBoundingClientRect().bottom >= clientY)
    if (page < 0) page = els.findLastIndex((el) => el)
    const at = page >= 0 && onPage(page, clientX, clientY)
    return at ? { page, x: at[0], y: at[1] } : null
  }

  // Zooms to `next`, keeping `anchor` at (clientX, clientY) on screen.
  const zoomTo = (next: number, anchor: Anchor | null, clientX: number, clientY: number): void => {
    const box = scroller.current
    const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next))
    zoomNow.current = clamped
    flushSync(() => setZoom(clamped))
    const rect = anchor && pageEls.current[anchor.page]?.getBoundingClientRect()
    if (!box || !rect) return
    const scale = rect.width / PAGE_WIDTH
    box.scrollLeft += rect.left + anchor.x * scale - clientX
    box.scrollTop += rect.top + anchor.y * scale - clientY
  }

  // Ctrl + scroll, or a trackpad pinch, zooms towards the pointer, as on boards.
  // Attached by hand because React's wheel listener can't preventDefault.
  useEffect(() => {
    const box = scroller.current
    if (!box) return
    const onWheel = (event: WheelEvent): void => {
      if (!event.ctrlKey) return
      event.preventDefault()
      const anchor = anchorAt(event.clientX, event.clientY)
      zoomTo(zoomNow.current * wheelZoom(event.deltaY), anchor, event.clientX, event.clientY)
    }
    box.addEventListener('wheel', onWheel, { passive: false })
    return () => box.removeEventListener('wheel', onWheel)
    // anchorAt and zoomTo only read refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Back to fitting the window, round the middle of the view.
  const fitZoom = (): void => {
    const rect = scroller.current?.getBoundingClientRect()
    if (!rect) return
    const [x, y] = [rect.left + rect.width / 2, rect.top + rect.height / 2]
    zoomTo(1, anchorAt(x, y), x, y)
    centre()
  }

  // The pages have room to either side, to pull them away from the edge your hand
  // is on (.ink-pages). They start in the middle of it.
  const centre = (): void => {
    const box = scroller.current
    if (box) box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2
  }
  useLayoutEffect(centre, [])

  // A second finger down while one scrolls: pinching.
  const startPinch = (id: number, other: number): void => {
    const [a, b] = [fingers.current.get(id), fingers.current.get(other)]
    if (!a || !b) return
    const [x, y] = [(a.x + b.x) / 2, (a.y + b.y) / 2]
    const anchor = anchorAt(x, y)
    if (!anchor) return
    stopFling()
    gesture.current = {
      kind: 'pinch',
      id,
      other,
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      zoom: zoomNow.current,
      anchor
    }
  }

  const scrollFrom = (id: number, x: number, y: number, time: number): Gesture => ({
    kind: 'scroll',
    id,
    x,
    y,
    time,
    vx: 0,
    vy: 0
  })

  const pageAt = (clientX: number, clientY: number): number => {
    return pageEls.current.findIndex((el) => {
      const rect = el?.getBoundingClientRect()
      return (
        rect &&
        clientY >= rect.top &&
        clientY <= rect.bottom &&
        clientX >= rect.left &&
        clientX <= rect.right
      )
    })
  }

  const clearLive = (): void => {
    const canvas = live.current
    const ctx = context.current
    if (!canvas || !ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
  }

  // Draws the stroke so far, and `ahead` (where the pen is predicted to go next).
  const drawLive = (stroke: Extract<Gesture, { kind: 'draw' }>, ahead: number[][]): void => {
    const canvas = live.current
    const ctx = context.current
    const rect = pageEls.current[stroke.page]?.getBoundingClientRect()
    if (!canvas || !ctx || !rect) return
    const area = canvas.getBoundingClientRect()
    const scale = rect.width / PAGE_WIDTH
    const dpr = devicePixelRatio
    clearLive()
    ctx.setTransform(
      dpr * scale,
      0,
      0,
      dpr * scale,
      dpr * (rect.left - area.left),
      dpr * (rect.top - area.top)
    )
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, PAGE_WIDTH, PAGE_HEIGHT)
    ctx.clip()
    ctx.fillStyle = stroke.shown
    ctx.fill(
      new Path2D(outline([...stroke.points, ...ahead], stroke.size, stroke.simulated, false))
    )
    ctx.restore()
  }

  const pointOf = (event: PointerEvent, page: number): number[] | null => {
    const at = onPage(page, event.clientX, event.clientY)
    return at && [...at, event.pointerType === 'pen' ? event.pressure : 0.5]
  }

  // Takes away every stroke the eraser touches on its way from where it last was to
  // (clientX, clientY): all along the way, so a quick swipe misses nothing between
  // the pointer's samples.
  const erase = (
    stroke: Extract<Gesture, { kind: 'erase' }>,
    clientX: number,
    clientY: number
  ): void => {
    const steps = Math.max(1, Math.ceil(Math.hypot(clientX - stroke.x, clientY - stroke.y) / 3))
    let next: InkPage[] | null = null
    for (let i = 1; i <= steps; i++) {
      const x = stroke.x + ((clientX - stroke.x) * i) / steps
      const y = stroke.y + ((clientY - stroke.y) * i) / steps
      const index = pageAt(x, y)
      const page = (next ?? latest.current)[index]
      const at = page && onPage(index, x, y)
      if (!at) continue
      const kept = page.strokes.filter((line) => !touches(line, at[0], at[1], ERASER_RADIUS))
      if (kept.length === page.strokes.length) continue
      next ??= latest.current.slice()
      next[index] = { ...page, strokes: kept }
    }
    stroke.x = clientX
    stroke.y = clientY
    if (!next) return
    change(next, !stroke.recorded)
    stroke.recorded = true
  }

  const onPointerDown = (event: React.PointerEvent): void => {
    const native = event.nativeEvent
    const target = event.currentTarget
    if (event.pointerType === 'touch') {
      // One finger scrolls, two pinch to zoom; a hand resting near the pen does nothing.
      const current = gesture.current
      if (event.timeStamp - penAt.current < PALM_MS) return
      if (current && current.kind !== 'scroll') return
      fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
      target.setPointerCapture(event.pointerId)
      if (current) return startPinch(current.id, event.pointerId)
      stopFling()
      gesture.current = scrollFrom(event.pointerId, event.clientX, event.clientY, event.timeStamp)
      return
    }
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (event.pointerType === 'pen') {
      penAt.current = event.timeStamp
      // The pen wins over a hand that started scrolling or zooming first.
      const kind = gesture.current?.kind
      if (kind === 'scroll' || kind === 'pinch') gesture.current = null
      stopFling()
    }
    if (gesture.current) return
    event.preventDefault()
    target.setPointerCapture(event.pointerId)
    // The pen's own eraser end, or the Eraser tool.
    if (tools.tool === 'eraser' || (native.buttons & 32) !== 0) {
      const stroke = {
        kind: 'erase' as const,
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        recorded: false
      }
      gesture.current = stroke
      erase(stroke, event.clientX, event.clientY)
      return
    }
    const page = pageAt(event.clientX, event.clientY)
    const point = page >= 0 && pointOf(native, page)
    if (!point) return
    const shown = tools.color === INK ? getComputedStyle(target).color : tools.color
    const stroke: Gesture = {
      kind: 'draw',
      id: event.pointerId,
      page,
      points: [point],
      color: tools.color,
      shown,
      size: tools.size,
      simulated: event.pointerType !== 'pen'
    }
    gesture.current = stroke
    drawLive(stroke, [])
  }

  const onPointerMove = (event: React.PointerEvent): void => {
    const native = event.nativeEvent
    if (event.pointerType === 'pen') penAt.current = event.timeStamp
    const finger = fingers.current.get(event.pointerId)
    if (finger) Object.assign(finger, { x: event.clientX, y: event.clientY })
    const current = gesture.current
    if (current?.kind === 'pinch') {
      const [a, b] = [fingers.current.get(current.id), fingers.current.get(current.other)]
      if (!finger || !a || !b) return
      const spread = Math.hypot(a.x - b.x, a.y - b.y) / current.distance
      zoomTo(current.zoom * spread, current.anchor, (a.x + b.x) / 2, (a.y + b.y) / 2)
      return
    }
    if (!current || current.id !== event.pointerId) return
    // Every sample since the last frame, not just the latest, so fast strokes stay smooth.
    const samples = native.getCoalescedEvents?.() ?? []
    const all = samples.length ? samples : [native]
    if (current.kind === 'scroll') {
      const box = scroller.current
      if (!box) return
      const [dx, dy] = [event.clientX - current.x, event.clientY - current.y]
      box.scrollLeft -= dx
      box.scrollTop -= dy
      const dt = event.timeStamp - current.time
      if (dt > 0) {
        current.vx = 0.8 * (dx / dt) + 0.2 * current.vx
        current.vy = 0.8 * (dy / dt) + 0.2 * current.vy
      }
      Object.assign(current, { x: event.clientX, y: event.clientY, time: event.timeStamp })
    } else if (current.kind === 'erase') {
      for (const sample of all) erase(current, sample.clientX, sample.clientY)
    } else {
      for (const sample of all) {
        const point = pointOf(sample, current.page)
        if (point) current.points.push(point)
      }
      // With the Ink API the system draws ahead of the pen; without it, guess.
      const ahead = presenter.current
        ? []
        : (native.getPredictedEvents?.() ?? [])
            .map((sample) => pointOf(sample, current.page))
            .filter((point): point is number[] => point !== null)
      drawLive(current, ahead)
      const rect = pageEls.current[current.page]?.getBoundingClientRect()
      const last = current.points[current.points.length - 1]
      if (presenter.current && rect) {
        presenter.current.updateInkTrailStartPoint(native, {
          color: current.shown,
          diameter: Math.max(1, widthAt(current.size, last[2]) * (rect.width / PAGE_WIDTH))
        })
      }
    }
  }

  // One of the two fingers lifting: the other carries on scrolling.
  const endPinch = (event: React.PointerEvent): boolean => {
    const current = gesture.current
    if (current?.kind !== 'pinch') return false
    if (event.pointerId !== current.id && event.pointerId !== current.other) return true
    const stays = event.pointerId === current.id ? current.other : current.id
    const finger = fingers.current.get(stays)
    gesture.current = finger ? scrollFrom(stays, finger.x, finger.y, event.timeStamp) : null
    return true
  }

  const onPointerUp = (event: React.PointerEvent): void => {
    fingers.current.delete(event.pointerId)
    if (endPinch(event)) return
    const current = gesture.current
    if (!current || current.id !== event.pointerId) return
    gesture.current = null
    if (current.kind === 'scroll') {
      // A flick keeps scrolling, slowing down.
      const recent = event.timeStamp - current.time < 80
      let [vx, vy] = recent ? [current.vx, current.vy] : [0, 0]
      let last = event.timeStamp
      const step = (now: number): void => {
        const box = scroller.current
        const dt = now - last
        last = now
        if (!box || Math.hypot(vx, vy) < 0.02) return
        box.scrollLeft -= vx * dt
        box.scrollTop -= vy * dt
        const decay = Math.pow(0.995, dt)
        vx *= decay
        vy *= decay
        fling.current = requestAnimationFrame(step)
      }
      fling.current = requestAnimationFrame(step)
    } else if (current.kind === 'draw') {
      const next = latest.current.slice()
      while (next.length <= current.page) next.push(emptyPage())
      const page = next[current.page]
      const stroke = makeStroke(current.points, current.color, current.size, current.simulated)
      next[current.page] = { ...page, strokes: [...page.strokes, stroke] }
      change(next)
      clearLive()
    }
  }

  const onPointerCancel = (event: React.PointerEvent): void => {
    fingers.current.delete(event.pointerId)
    if (endPinch(event)) return
    if (gesture.current?.id !== event.pointerId) return
    gesture.current = null
    clearLive()
  }

  if (read.error) return <p className="ink-error">{read.error}</p>

  // A blank page always waits after the last one written on.
  const last = pages[pages.length - 1]
  const shown = last.strokes.length || last.extra.length ? [...pages, BLANK] : pages

  return (
    <div className="ink-editor" ref={root}>
      <div
        className={tools.tool === 'eraser' ? 'ink-scroll erasing' : 'ink-scroll'}
        ref={scroller}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        // Holding the pen still is a right-click on Windows; here it's just writing.
        onContextMenu={(event) => event.preventDefault()}
      >
        <div className="ink-pages" style={{ '--ink-zoom': zoom } as React.CSSProperties}>
          {shown.map((page, index) => (
            <Page key={index} page={page} index={index} paper={paper} setElement={setPageEl} />
          ))}
        </div>
      </div>
      <canvas className="ink-live" ref={live} />
      <div className="board-toolbars" onPointerDown={(event) => event.stopPropagation()}>
        <div className="board-toolbar" role="toolbar" aria-label="Pen">
          <button
            className={tools.tool === 'pen' ? 'nav-button wide active' : 'nav-button wide'}
            onClick={() => setTools({ ...tools, tool: 'pen' })}
            aria-pressed={tools.tool === 'pen'}
          >
            Pen
          </button>
          <button
            className={tools.tool === 'eraser' ? 'nav-button wide active' : 'nav-button wide'}
            onClick={() => setTools({ ...tools, tool: 'eraser' })}
            aria-pressed={tools.tool === 'eraser'}
            title="Eraser (or turn the pen over)"
          >
            Eraser
          </button>
          <span className="board-toolbar-divider" />
          {COLORS.map((color) => (
            <button
              key={color}
              className={
                tools.tool === 'pen' && tools.color === color
                  ? 'nav-button ink-swatch picked'
                  : 'nav-button ink-swatch'
              }
              onClick={() => setTools({ ...tools, tool: 'pen', color })}
              aria-label={color === INK ? 'Ink' : color}
              aria-pressed={tools.color === color}
            >
              <span style={{ background: color === INK ? 'var(--ink-color)' : color }} />
            </button>
          ))}
          <span className="board-toolbar-divider" />
          {SIZES.map((size) => (
            <button
              key={size}
              className={
                tools.tool === 'pen' && tools.size === size
                  ? 'nav-button ink-size picked'
                  : 'nav-button ink-size'
              }
              onClick={() => setTools({ ...tools, tool: 'pen', size })}
              aria-label={`Pen width ${size}`}
              aria-pressed={tools.size === size}
            >
              <span style={{ width: size * 2, height: size * 2 }} />
            </button>
          ))}
          <span className="board-toolbar-divider" />
          <div className="ink-paper-picker" ref={paperPicker}>
            <button
              className="nav-button"
              onClick={() => setPaperOpen(!paperOpen)}
              aria-expanded={paperOpen}
              title={`Paper: ${PAPER_NAMES[paper]}`}
            >
              <PaperIcon paper={paper} />
            </button>
            {paperOpen && (
              <div className="ink-paper-menu" role="menu" aria-label="Paper">
                {PAPERS.map((option) => (
                  <button
                    key={option}
                    role="menuitemradio"
                    aria-checked={paper === option}
                    className={paper === option ? 'ink-paper-option picked' : 'ink-paper-option'}
                    onClick={() => choosePaper(option)}
                  >
                    <PaperIcon paper={option} />
                    {PAPER_NAMES[option]}
                  </button>
                ))}
              </div>
            )}
          </div>
          <span className="board-toolbar-divider" />
          <button
            className="nav-button"
            onClick={() => travel('undo')}
            disabled={!canTravel.undo}
            title="Undo (Ctrl+Z)"
          >
            ↶
          </button>
          <button
            className="nav-button"
            onClick={() => travel('redo')}
            disabled={!canTravel.redo}
            title="Redo (Ctrl+Y)"
          >
            ↷
          </button>
          <span className="board-toolbar-divider" />
          <button
            className="nav-button wide board-zoom"
            onClick={fitZoom}
            title="Fit the page to the window (pinch or Ctrl + scroll to zoom)"
          >
            {Math.round(zoom * 100)}%
          </button>
        </div>
      </div>
    </div>
  )
}

interface PageProps {
  page: InkPage
  index: number
  paper: Paper
  setElement: (index: number, el: SVGSVGElement | null) => void
}

// One page and its strokes. Only redrawn when its own strokes, or the paper, change.
const Page = memo(function Page({ page, index, paper, setElement }: PageProps): React.JSX.Element {
  const rules = rulesOf(paper)
  return (
    <svg
      className="ink-page"
      viewBox={`0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}`}
      ref={(el) => setElement(index, el)}
    >
      <rect className="paper" width={PAGE_WIDTH} height={PAGE_HEIGHT} />
      {rules && <path className="rules" d={rules.d} strokeWidth={rules.width} />}
      {page.strokes.map((stroke, i) => (
        <path key={i} d={stroke.d} fill={stroke.color} />
      ))}
    </svg>
  )
})

export default InkEditor
