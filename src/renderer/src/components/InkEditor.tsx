import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import { flushSync } from 'react-dom'
import { wheelZoom } from '../camera'
import { imageFiles, imagePath, imageSize, imageUrl, saveImage } from '../editor/images'
import { messageOf } from '../errors'
import {
  emptyPage,
  INK,
  isBlank,
  makeStroke,
  pressureAt,
  radiusAt,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  PAPERS,
  parseInk,
  rulesOf,
  serializeInk,
  type Paper,
  touches,
  type InkImage,
  type InkPage
} from '../ink'
import { THUMBNAIL_WIDTH, thumbnail } from '../thumbnails'
import { saved, useAutosave } from '../useAutosave'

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
// The most room a new image takes, in page units: the page's width less a margin,
// and some of its height, leaving space to write about it. Smaller images keep
// their size, a pixel to a page unit.
const NEW_IMAGE = { width: PAGE_WIDTH - 96, height: 640 }
// An image that can't be measured (SVG, for one) starts this size.
const UNKNOWN_IMAGE = 320
// How far down and right each of several images added at once lands from the last.
const IMAGE_STEP = 24
// The smallest an image can be made, along its shorter side, in page units.
const MIN_IMAGE = 24
// A selected image's corner handles: drawn this big, and reachable this far from
// the corner (fingertip-sized), in screen pixels whatever the zoom.
const HANDLE_RADIUS = 9
const HANDLE_REACH = 24
// Which pen you were using is a preference, not part of the note.
const TOOLS_KEY = 'ink-tools'

// The page always waiting after the last one with anything on it. Never changed.
const BLANK = emptyPage()

type Gesture =
  | {
      kind: 'draw'
      id: number
      page: number
      // [x, y, pressure as drawn] (pressureAt).
      points: number[][]
      // The line's edges either side of each point but the newest, for drawing it
      // live: worked out once each, when the point after it settles the line's
      // direction there, and never moved after.
      left: number[][]
      right: number[][]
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
  // Moving an image (corner null) or resizing it by a corner (0-3, clockwise from
  // the top left). `start` is where the pointer was on the page; `box`, the image then.
  | {
      kind: 'image'
      id: number
      page: number
      index: number
      corner: number | null
      start: number[]
      box: InkImage
      recorded: boolean
    }

// Which image is selected: page and place in its list.
interface Picked {
  page: number
  index: number
}

// How many screen pixels a page unit is, which changes with the zoom and the
// window. Kept out of React state so the pages don't all redraw as it changes; the
// few things that depend on it (handles, sharper images) subscribe.
interface Scale {
  get: () => number
  set: (value: number) => void
  subscribe: (listener: () => void) => () => void
}

function makeScale(): Scale {
  let value = 1
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set: (next) => {
      if (next === value) return
      value = next
      listeners.forEach((listener) => listener())
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
}

// The line's edges either side of `point`, as wide as the pen draws there, square
// to the way it goes from `from` to `to` (the points either side of it).
function edgesAt(point: number[], from: number[], to: number[], size: number): number[][] {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]]
  const length = Math.hypot(dx, dy) || 1
  const radius = radiusAt(size, point[2])
  const [nx, ny] = [(-dy / length) * radius, (dx / length) * radius]
  return [
    [point[0] + nx, point[1] + ny],
    [point[0] - nx, point[1] - ny]
  ]
}

// An image's corners, clockwise from the top left.
const cornersOf = ({ x, y, width, height }: InkImage): number[][] => [
  [x, y],
  [x + width, y],
  [x + width, y + height],
  [x, y + height]
]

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
  tool: 'pen' | 'eraser' | 'select'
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

  // The selected image (with the Select tool). Its place in the list can change
  // with undo, so undoing clears it.
  const [picked, setPicked] = useState<Picked | null>(null)

  // Every image this note has linked since it was opened. Ones it no longer links
  // when it's closed (deleted, or pasted and undone) are thrown away then, if
  // nothing else links them either; until then undo can bring them back.
  const linkedImages = useRef(new Set<string>())
  const imagePathsOf = (all: InkPage[]): string[] =>
    all.flatMap((page) => page.images.flatMap((image) => imagePath(path, image.href) ?? []))
  useEffect(() => {
    const linked = linkedImages.current
    imagePathsOf(latest.current).forEach((image) => linked.add(image))
    return () => {
      // After the last save (useAutosave flushes it as this closes), so the note on
      // disk no longer links them.
      const kept = new Set(imagePathsOf(latest.current))
      const dropped = [...linked].filter((image) => !kept.has(image))
      if (!dropped.length) return
      // A moment later, so that save has certainly started.
      setTimeout(() => {
        saved()
          .then(() => window.api.tidyImages(dropped))
          .catch(console.error)
      })
    }
    // Once, on opening and closing; it reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const travel = (from: 'undo' | 'redo'): void => {
    const to = from === 'undo' ? 'redo' : 'undo'
    const back = history.current[from].pop()
    if (!back) return
    history.current[to].push(latest.current)
    latest.current = back
    setPicked(null)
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

  // Measured from the first page, which is always there.
  const [scale] = useState(makeScale)
  useEffect(() => {
    const first = pageEls.current[0]
    if (!first) return
    const measure = new ResizeObserver(() =>
      scale.set(first.getBoundingClientRect().width / PAGE_WIDTH)
    )
    measure.observe(first)
    return () => measure.disconnect()
  }, [scale])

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

  // The middle of the view, on screen.
  const viewCentre = (): { x: number; y: number } | null => {
    const rect = scroller.current?.getBoundingClientRect()
    return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null
  }

  // Saves image files next to the note and puts them on the page at (clientX,
  // clientY), centred there but kept on the page. One undo step for them all.
  const addImages = async (files: File[], clientX: number, clientY: number): Promise<void> => {
    const anchor = anchorAt(clientX, clientY)
    if (!anchor || !files.length) return
    const added: InkImage[] = []
    for (const file of files) {
      const saved = await saveImage(path, file)
      const size = (await imageSize(file)) ?? { width: UNKNOWN_IMAGE, height: UNKNOWN_IMAGE }
      const scale = Math.min(1, NEW_IMAGE.width / size.width, NEW_IMAGE.height / size.height)
      const [width, height] = [size.width * scale, size.height * scale]
      const step = added.length * IMAGE_STEP
      const clamp = (value: number, room: number): number => Math.max(0, Math.min(room, value))
      added.push({
        // Saved in the note's own folder, so the link is just its name.
        href: encodeURI(saved.split('/').pop()!),
        x: clamp(anchor.x - width / 2 + step, PAGE_WIDTH - width),
        y: clamp(anchor.y - height / 2 + step, PAGE_HEIGHT - height),
        width,
        height
      })
    }
    const next = latest.current.slice()
    while (next.length <= anchor.page) next.push(emptyPage())
    const page = next[anchor.page]
    next[anchor.page] = { ...page, images: [...page.images, ...added] }
    imagePathsOf(next).forEach((image) => linkedImages.current.add(image))
    change(next)
  }

  // Pasting images puts them in the middle of the view.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent): void => {
      if (event.defaultPrevented) return
      // Typing somewhere, like the search box: that's where the paste goes.
      const target = event.target as HTMLElement
      if (target.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target.tagName)) return
      const files = imageFiles(event.clipboardData?.files)
      const centre = viewCentre()
      if (!files.length || !centre) return
      event.preventDefault()
      addImages(files, centre.x, centre.y).catch(console.error)
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  })

  // The toolbar's Image button: picking image files, for when there's nothing to
  // paste or drop (on a tablet, say).
  const imagePicker = useRef<HTMLInputElement>(null)
  const onPickImages = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const files = imageFiles(event.target.files)
    event.target.value = ''
    const centre = viewCentre()
    if (centre) addImages(files, centre.x, centre.y).catch(console.error)
  }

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

  // Draws the stroke so far as one shape: its edges (settled point by point, and
  // never moved after: addPoint), round at both ends. Only the tip, at the newest
  // point, changes from one draw to the next, so the line doesn't shift as it
  // grows. Exactly through the points, with nothing smoothing it from behind, so
  // the line is right under the pen.
  const drawLive = (stroke: Extract<Gesture, { kind: 'draw' }>): void => {
    const ctx = context.current
    const rect = pageEls.current[stroke.page]?.getBoundingClientRect()
    const area = live.current?.getBoundingClientRect()
    if (!ctx || !rect || !area) return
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
    const { points, left, right, size } = stroke
    const [first, tip] = [points[0], points[points.length - 1]]
    // One outline, filled once: themes' ink can be see-through, and where two
    // fills overlapped it would show darker.
    ctx.beginPath()
    if (points.length === 1) {
      ctx.arc(first[0], first[1], radiusAt(size, first[2]), 0, 2 * Math.PI)
    } else {
      const [tipLeft] = edgesAt(tip, points[points.length - 2], tip, size)
      // Half round the end, from the left edge to the right, by way of the front.
      const roundEnd = (at: number[], from: number[]): void => {
        const angle = Math.atan2(from[1] - at[1], from[0] - at[0])
        ctx.arc(at[0], at[1], radiusAt(size, at[2]), angle, angle - Math.PI, true)
      }
      ctx.moveTo(left[0][0], left[0][1])
      for (const [x, y] of left) ctx.lineTo(x, y)
      ctx.lineTo(tipLeft[0], tipLeft[1])
      roundEnd(tip, tipLeft)
      for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1])
      roundEnd(first, right[0])
      ctx.closePath()
    }
    ctx.fill()
    ctx.restore()
  }

  // Adds where `event` is to the stroke, with the pressure it's drawn with. The
  // point before it now knows which way the line goes through it, so its edges are
  // settled.
  const addPoint = (stroke: Extract<Gesture, { kind: 'draw' }>, event: PointerEvent): void => {
    const at = onPage(stroke.page, event.clientX, event.clientY)
    if (!at) return
    const { points, size } = stroke
    const before = points[points.length - 1] ?? null
    if (before && before[0] === at[0] && before[1] === at[1]) return
    const raw = event.pointerType === 'pen' ? event.pressure : 0.5
    const pressure = pressureAt(before, at[0], at[1], raw, size, stroke.simulated)
    points.push([at[0], at[1], pressure])
    const n = points.length
    if (n < 2) return
    const [edgeLeft, edgeRight] = edgesAt(
      points[n - 2],
      points[Math.max(0, n - 3)],
      points[n - 1],
      size
    )
    stroke.left.push(edgeLeft)
    stroke.right.push(edgeRight)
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

  // With the Select tool, what's at (clientX, clientY): a corner of the selected
  // image, or else the image on top there.
  const imageAt = (
    clientX: number,
    clientY: number
  ): { page: number; index: number; corner: number | null; at: number[] } | null => {
    const selected = picked && latest.current[picked.page]?.images[picked.index]
    const near = selected && onPage(picked.page, clientX, clientY)
    if (selected && near) {
      const reach = HANDLE_REACH / scale.get()
      const corner = cornersOf(selected).findIndex(
        ([x, y]) => Math.hypot(near[0] - x, near[1] - y) <= reach
      )
      if (corner >= 0) return { ...picked, corner, at: near }
    }
    const page = pageAt(clientX, clientY)
    const at = page >= 0 && onPage(page, clientX, clientY)
    if (!at) return null
    const images = latest.current[page]?.images ?? []
    for (let index = images.length - 1; index >= 0; index--) {
      const { x, y, width, height } = images[index]
      if (at[0] >= x && at[0] <= x + width && at[1] >= y && at[1] <= y + height) {
        return { page, index, corner: null, at }
      }
    }
    return null
  }

  // Starts moving or resizing whatever image is at the pointer, selecting it.
  // False if there's none there.
  const grabImage = (event: React.PointerEvent): boolean => {
    const found = imageAt(event.clientX, event.clientY)
    const box = found && latest.current[found.page].images[found.index]
    if (!found || !box) return false
    setPicked({ page: found.page, index: found.index })
    gesture.current = {
      kind: 'image',
      id: event.pointerId,
      page: found.page,
      index: found.index,
      corner: found.corner,
      start: found.at,
      box,
      recorded: false
    }
    return true
  }

  // Moves the image being dragged, or resizes it from the corner being dragged
  // (keeping its shape, the opposite corner staying put). It always stays on its page.
  const dragImage = (
    current: Extract<Gesture, { kind: 'image' }>,
    clientX: number,
    clientY: number
  ): void => {
    const at = onPage(current.page, clientX, clientY)
    if (!at) return
    const [dx, dy] = [at[0] - current.start[0], at[1] - current.start[1]]
    const box = current.box
    const clamp = (value: number, low: number, high: number): number =>
      Math.max(low, Math.min(high, value))
    let next: InkImage
    if (current.corner === null) {
      next = {
        ...box,
        x: clamp(box.x + dx, 0, PAGE_WIDTH - box.width),
        y: clamp(box.y + dy, 0, PAGE_HEIGHT - box.height)
      }
    } else {
      const right = current.corner === 1 || current.corner === 2
      const bottom = current.corner >= 2
      // The corner that stays put.
      const ax = right ? box.x : box.x + box.width
      const ay = bottom ? box.y : box.y + box.height
      const [cx, cy] = cornersOf(box)[current.corner]
      const wide = (right ? cx + dx - ax : ax - cx - dx) / box.width
      const tall = (bottom ? cy + dy - ay : ay - cy - dy) / box.height
      const roomX = (right ? PAGE_WIDTH - ax : ax) / box.width
      const roomY = (bottom ? PAGE_HEIGHT - ay : ay) / box.height
      const least = MIN_IMAGE / Math.min(box.width, box.height)
      const factor = clamp(Math.max(wide, tall), least, Math.min(roomX, roomY))
      const [width, height] = [box.width * factor, box.height * factor]
      next = {
        ...box,
        x: right ? ax : ax - width,
        y: bottom ? ay : ay - height,
        width,
        height
      }
    }
    const page = latest.current[current.page]
    const was = page?.images[current.index]
    if (!was || (['x', 'y', 'width', 'height'] as const).every((key) => was[key] === next[key])) {
      return
    }
    const images = page.images.slice()
    images[current.index] = next
    const all = latest.current.slice()
    all[current.page] = { ...page, images }
    // One undo step for the whole drag.
    change(all, !current.recorded)
    current.recorded = true
  }

  // Takes the selected image off the page. Its file stays until the note is closed,
  // so undo can bring it back.
  const removePicked = (): void => {
    const page = picked && latest.current[picked.page]
    if (!picked || !page?.images[picked.index]) return
    const all = latest.current.slice()
    all[picked.page] = { ...page, images: page.images.filter((_, i) => i !== picked.index) }
    setPicked(null)
    change(all)
  }
  const removePickedRef = useRef(removePicked)
  useEffect(() => {
    removePickedRef.current = removePicked
  })

  // Delete or Backspace takes the selected image away; Escape lets go of it.
  const hasPick = picked !== null && tools.tool === 'select'
  useEffect(() => {
    if (!hasPick) return
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement
      if (target.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target.tagName)) return
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        removePickedRef.current()
      } else if (event.key === 'Escape') {
        // Rather than App's going up a level.
        event.preventDefault()
        setPicked(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [hasPick])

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
      // With the Select tool, a finger on an image moves it; anywhere else, lets go
      // of it and scrolls.
      if (tools.tool === 'select') {
        if (grabImage(event)) return
        setPicked(null)
      }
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
    if (tools.tool === 'select') {
      if (!grabImage(event)) setPicked(null)
      return
    }
    const page = pageAt(event.clientX, event.clientY)
    if (page < 0) return
    // The theme's ink colour as the page draws it, so the line doesn't change colour
    // when the pen lifts and the page takes it over.
    const pageEl = pageEls.current[page]
    const shown = tools.color === INK && pageEl ? getComputedStyle(pageEl).color : tools.color
    const stroke: Extract<Gesture, { kind: 'draw' }> = {
      kind: 'draw',
      id: event.pointerId,
      page,
      points: [],
      left: [],
      right: [],
      color: tools.color,
      shown,
      size: tools.size,
      simulated: event.pointerType !== 'pen'
    }
    addPoint(stroke, native)
    if (!stroke.points.length) return
    gesture.current = stroke
    drawLive(stroke)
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
    if (current.kind === 'image') return dragImage(current, event.clientX, event.clientY)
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
      for (const sample of all) addPoint(current, sample)
      drawLive(current)
      // The system carries the line on from here to wherever the pen is by the
      // time the screen updates, as wide as the line is here.
      const rect = pageEls.current[current.page]?.getBoundingClientRect()
      const last = current.points[current.points.length - 1]
      if (presenter.current && rect) {
        presenter.current.updateInkTrailStartPoint(native, {
          color: current.shown,
          diameter: Math.max(1, 2 * radiusAt(current.size, last[2]) * (rect.width / PAGE_WIDTH))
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
  const shown = isBlank(last) ? pages : [...pages, BLANK]

  return (
    <div
      className="ink-editor"
      ref={root}
      // The page's own images aren't dragged out as files; moving them is the Select
      // tool's. And a drop that isn't image files does nothing, rather than the
      // window opening whatever it was.
      onDragStart={(event) => event.preventDefault()}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault()
        const files = imageFiles(event.dataTransfer.files)
        if (files.length) addImages(files, event.clientX, event.clientY).catch(console.error)
      }}
    >
      <div
        className={
          tools.tool === 'pen'
            ? 'ink-scroll'
            : `ink-scroll ${tools.tool === 'eraser' ? 'erasing' : 'selecting'}`
        }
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
            <Page
              key={index}
              page={page}
              index={index}
              paper={paper}
              notePath={path}
              picked={hasPick && picked?.page === index ? picked.index : null}
              scale={scale}
              setElement={setPageEl}
            />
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
          <button
            className={tools.tool === 'select' ? 'nav-button wide active' : 'nav-button wide'}
            onClick={() => {
              setPicked(null)
              setTools({ ...tools, tool: 'select' })
            }}
            aria-pressed={tools.tool === 'select'}
            title="Select images, to move, resize or delete them"
          >
            Select
          </button>
          {hasPick && (
            <button
              className="nav-button wide"
              onClick={removePicked}
              title="Delete the selected image (Delete)"
            >
              Delete
            </button>
          )}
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
          <button
            className="nav-button"
            onClick={() => imagePicker.current?.click()}
            title="Add an image (or paste or drop one)"
            aria-label="Add an image"
          >
            <svg className="ink-icon" viewBox="0 0 16 16" aria-hidden="true">
              <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" />
              <circle cx="5.5" cy="6" r="1.25" />
              <path d="M1.5 12L6 8.5L9 11L11 9L14.5 12" />
            </svg>
          </button>
          <input
            ref={imagePicker}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={onPickImages}
          />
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
  // The note's garden path, which its images' links are relative to.
  notePath: string
  // Which of its images is selected, if any.
  picked: number | null
  scale: Scale
  setElement: (index: number, el: SVGSVGElement | null) => void
}

// One page, its images and its strokes. Only redrawn when what's on it, or the
// paper, changes.
const Page = memo(function Page({
  page,
  index,
  paper,
  notePath,
  picked,
  scale,
  setElement
}: PageProps): React.JSX.Element {
  const rules = rulesOf(paper)
  const selected = picked === null ? null : page.images[picked]
  return (
    <svg
      className="ink-page"
      viewBox={`0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}`}
      ref={(el) => setElement(index, el)}
    >
      <rect className="paper" width={PAGE_WIDTH} height={PAGE_HEIGHT} />
      {rules && <path className="rules" d={rules.d} strokeWidth={rules.width} />}
      {page.images.map((image, i) => (
        <InkPicture key={`${i} ${image.href}`} image={image} notePath={notePath} scale={scale} />
      ))}
      {page.strokes.map((stroke, i) => (
        <path key={i} d={stroke.d} fill={stroke.color} />
      ))}
      {selected && <Selection image={selected} scale={scale} />}
    </svg>
  )
})

interface InkPictureProps {
  image: InkImage
  notePath: string
  scale: Scale
}

// An image on a page: a small copy (thumbnails.ts) unless it's drawn wider than
// that, when the full image is swapped in once it's decoded, so zooming in never
// flashes an empty box. One whose file is missing shows as a dashed box, so it's
// still there to see, and to move or delete.
function InkPicture({ image, notePath, scale }: InkPictureProps): React.JSX.Element | null {
  const url = imageUrl(notePath, image.href)
  const wantFull = useSyncExternalStore(
    scale.subscribe,
    () => image.width * scale.get() * devicePixelRatio > THUMBNAIL_WIDTH
  )
  const [small, setSmall] = useState<{ url: string; src: string } | null>(null)
  const [fullReady, setFullReady] = useState<string | null>(null)
  const [broken, setBroken] = useState(false)

  useEffect(() => {
    if (!url) return
    let live = true
    thumbnail(url).then((src) => live && setSmall({ url, src }))
    return () => {
      live = false
    }
  }, [url])

  useEffect(() => {
    if (!url || !wantFull) return
    let live = true
    const full = new Image()
    full.src = url
    full.decode().then(
      () => live && setFullReady(url),
      () => live && setFullReady(url) // Let the <image> show whatever went wrong.
    )
    // Zoomed back out: the small copy again, letting the full image go.
    return () => {
      live = false
      full.src = ''
      setFullReady(null)
    }
  }, [url, wantFull])

  const box = { x: image.x, y: image.y, width: image.width, height: image.height }
  if (!url || broken) return <rect className="ink-image-broken" {...box} />
  const src = wantFull && fullReady === url ? url : small?.url === url ? small.src : null
  if (!src) return null
  return (
    // SVG's <image> fires error events too; the rule only knows HTML's.
    // eslint-disable-next-line react/no-unknown-property
    <image className="ink-image" href={src} {...box} onError={() => setBroken(true)} />
  )
}

// The selected image's outline and corner handles, the same size on screen at any
// zoom.
function Selection({ image, scale }: { image: InkImage; scale: Scale }): React.JSX.Element {
  const perUnit = useSyncExternalStore(scale.subscribe, scale.get)
  const line = 2 / perUnit
  return (
    <g className="ink-selection" strokeWidth={line}>
      <rect x={image.x} y={image.y} width={image.width} height={image.height} />
      {cornersOf(image).map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={HANDLE_RADIUS / perUnit} />
      ))}
    </g>
  )
}

export default InkEditor
