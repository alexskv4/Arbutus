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
  inLasso,
  INK,
  isBlank,
  makeStroke,
  movedStroke,
  outline,
  pressureAt,
  radiusAt,
  type Stroke,
  strokesFromText,
  strokesToText,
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
import { PEN_SIZES, usePenScale, useToolbarPlace } from '../handwriting'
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

const COLORS = [INK, '#3b7dd8', '#d64545', '#2f9e5f', '#e08a1e', '#8b5cd6']
// The strokes copied last, in any handwritten note: Paste in the menu uses them.
// (Copying puts them on the system clipboard too, which Ctrl+V reads.)
let copied: Stroke[] | null = null
const copy = (strokes: Stroke[]): void => {
  copied = strokes
}
// How far a duplicate lands from what it's a copy of, in page units.
const DUPLICATE_STEP = 24

// Something on the clipboard a handwritten note can paste: images (a screenshot,
// or one copied from a browser), or strokes copied from a note.
type Clip = { kind: 'images'; files: File[] } | { kind: 'strokes'; strokes: Stroke[] }

// What's on the system clipboard now, if it's something to paste: the newest thing
// copied, from anywhere. Failing that (the clipboard can't be read), strokes
// copied in Arbutus.
async function readClipboard(): Promise<Clip | null> {
  try {
    const items = await navigator.clipboard.read()
    const files: File[] = []
    for (const item of items) {
      const type = item.types.find((each) => each.startsWith('image/'))
      // Named as a pasted screenshot is, so it's saved under the note's name.
      if (type) files.push(new File([await item.getType(type)], 'image.png', { type }))
    }
    if (files.length) return { kind: 'images', files }
    for (const item of items) {
      if (!item.types.includes('text/plain')) continue
      const strokes = strokesFromText(await (await item.getType('text/plain')).text())
      if (strokes) return { kind: 'strokes', strokes }
    }
    return null
  } catch {
    return copied ? { kind: 'strokes', strokes: copied } : null
  }
}
// Pen widths at full pressure, in page units, before Settings' scale (handwriting.ts).
const SIZES = PEN_SIZES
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
// How close a pen (or finger) has to be to a stroke to pick it up, in screen pixels.
const STROKE_REACH = 6
const FINGER_REACH = 14
// A pen sample less than this far (in screen pixels) from the last one is jitter:
// it's left out, so the line's direction, and width, settle.
const MIN_STEP = 1.5
// A straight line within this many degrees of level or upright is made exactly so.
const SNAP_DEGREES = 3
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
      color: string
      // The colour as the screen draws it (the theme's, for INK).
      shown: string
      size: number
      simulated: boolean
      // A straight line (the pen's side button, or Shift with a mouse): from where
      // it started to wherever the pen is.
      straight: boolean
    }
  // Moving the selected strokes: `start` is where the pointer was on the page, and
  // (dx, dy) how far they've gone, shown until the pointer lifts.
  | { kind: 'strokes'; id: number; page: number; start: number[]; dx: number; dy: number }
  // Drawing round strokes to select them, on `page`.
  | { kind: 'lasso'; id: number; page: number; points: number[][] }
  // Where the eraser last was, on screen.
  | { kind: 'erase'; id: number; x: number; y: number; recorded: boolean }
  // One finger scrolling: where it is, and how fast it's been going (px/ms),
  // measured since `time`, when it was at (fromX, fromY).
  | {
      kind: 'scroll'
      id: number
      x: number
      y: number
      fromX: number
      fromY: number
      time: number
      vx: number
      vy: number
    }
  // Two fingers: `id` and `other`. The spot in the pages that was between them
  // (`held`: spotIn) stays between them, however they spread or move.
  | { kind: 'pinch'; id: number; other: number; distance: number; zoom: number; held: number[] }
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

// The box round some strokes, or null for none.
function boxOfAll(strokes: Stroke[]): Stroke['box'] | null {
  if (!strokes.length) return null
  return {
    left: Math.min(...strokes.map((stroke) => stroke.box.left)),
    top: Math.min(...strokes.map((stroke) => stroke.box.top)),
    right: Math.max(...strokes.map((stroke) => stroke.box.right)),
    bottom: Math.max(...strokes.map((stroke) => stroke.box.bottom))
  }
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
// A zoom with Ctrl + scroll is laid out properly once the wheel's been still this
// long (ms); until then it's shown as a picture of the pages, scaled.
const ZOOM_SETTLE_MS = 160
// A finger's flick: its speed measured over at least this long (ms), and no faster
// than this (px/ms), so the view can't be flung off to the far end.
const FLING_SAMPLE_MS = 8
const FLING_MAX = 4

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
  const penScale = usePenScale()
  const toolbarPlace = useToolbarPlace()
  // The toolbar's width dots follow the scale, as far as fits: the biggest no
  // more than 22px, the smallest no less than 3.
  const dotScale = Math.min(22 / (SIZES[2] * 2), Math.max(3 / (SIZES[0] * 2), penScale))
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
  // The selected strokes (with the Select tool), all on one page: the strokes
  // themselves, so after an undo any no longer there just aren't selected.
  const [chosen, setChosen] = useState<{ page: number; strokes: Set<Stroke> } | null>(null)
  // How far the selected strokes are being moved, shown until the pointer lifts.
  const [offset, setOffset] = useState<number[] | null>(null)
  const chosenOn = (all: InkPage[]): Stroke[] =>
    chosen ? (all[chosen.page]?.strokes ?? []).filter((stroke) => chosen.strokes.has(stroke)) : []
  const deselect = (): void => {
    setPicked(null)
    setChosen(null)
  }

  // The Select tool's menu (right-click, or a tap with the pen's side button held),
  // where it was opened, on screen.
  // `clip` is what's on the clipboard to paste there: undefined while it's being
  // looked at, null if there's nothing.
  const [menu, setMenu] = useState<{ x: number; y: number; clip?: Clip | null } | null>(null)
  useEffect(() => {
    if (!menu) return
    const onPointerDown = (event: PointerEvent): void => {
      if (!(event.target as Element).closest?.('.ink-menu')) setMenu(null)
    }
    // Escape closes just the menu, before anything else hears it.
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setMenu(null)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [menu])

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
    deselect()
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
  const pageEls = useRef<(HTMLDivElement | null)[]>([])
  const setPageEl = useCallback((index: number, el: HTMLDivElement | null) => {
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

  // The middle of the view, on screen.
  const viewCentre = (): { x: number; y: number } | null => {
    const rect = scroller.current?.getBoundingClientRect()
    return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null
  }

  // A zoom in progress (a pinch, or Ctrl + scroll), shown as a picture of the pages
  // scaled by `scale` and moved by (x, y): a transform the screen does by itself,
  // without laying out and drawing every page again at each step, which a big
  // note can't keep up with. `base` is where the pages were then. Laid out for
  // real (settleZoom) once the gesture rests.
  const pagesBox = useRef<HTMLDivElement>(null)
  const preview = useRef<{ scale: number; x: number; y: number; left: number; top: number } | null>(
    null
  )
  const settleTimer = useRef(0)
  useEffect(() => () => clearTimeout(settleTimer.current), [])

  // The zoom as it's shown: as laid out, times any preview.
  const zoomShown = (): number => zoomNow.current * (preview.current?.scale ?? 1)

  // Where (clientX, clientY) is in the pages, as they're laid out (not as a
  // preview shows them).
  const spotIn = (clientX: number, clientY: number): number[] => {
    const p = preview.current
    if (p) return [(clientX - p.left - p.x) / p.scale, (clientY - p.top - p.y) / p.scale]
    const rect = pagesBox.current?.getBoundingClientRect()
    return rect ? [clientX - rect.left, clientY - rect.top] : [0, 0]
  }

  // Shows the pages at zoom `next`, with the spot `held` (spotIn: by default,
  // whatever's at (clientX, clientY) now) at (clientX, clientY).
  const previewZoom = (next: number, clientX: number, clientY: number, held?: number[]): void => {
    const el = pagesBox.current
    if (!el) return
    const spot = held ?? spotIn(clientX, clientY)
    if (!preview.current) {
      const rect = el.getBoundingClientRect()
      preview.current = { scale: 1, x: 0, y: 0, left: rect.left, top: rect.top }
      el.style.transformOrigin = '0 0'
      el.style.willChange = 'transform'
    }
    const p = preview.current
    p.scale = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next)) / zoomNow.current
    p.x = clientX - p.left - p.scale * spot[0]
    p.y = clientY - p.top - p.scale * spot[1]
    el.style.transform = `translate(${p.x}px, ${p.y}px) scale(${p.scale})`
  }

  // Lays the pages out at the zoom being previewed, keeping what's in the middle
  // of the view where it is.
  const settleZoom = (): void => {
    clearTimeout(settleTimer.current)
    const p = preview.current
    const el = pagesBox.current
    if (!p || !el) return
    const centre = viewCentre()
    // Found while the preview's still showing, so it's what's on screen there.
    const anchor = centre && anchorAt(centre.x, centre.y)
    preview.current = null
    el.style.transform = ''
    el.style.willChange = ''
    if (centre) zoomTo(zoomNow.current * p.scale, anchor, centre.x, centre.y)
  }

  // Ctrl + scroll, or a trackpad pinch, zooms towards the pointer, as on boards.
  // Attached by hand because React's wheel listener can't preventDefault.
  useEffect(() => {
    const box = scroller.current
    if (!box) return
    const onWheel = (event: WheelEvent): void => {
      if (!event.ctrlKey) {
        // Scrolling: the zoom's laid out first, so the scroll is of the real pages.
        settleZoom()
        return
      }
      event.preventDefault()
      previewZoom(zoomShown() * wheelZoom(event.deltaY), event.clientX, event.clientY)
      clearTimeout(settleTimer.current)
      settleTimer.current = window.setTimeout(settleZoom, ZOOM_SETTLE_MS)
    }
    box.addEventListener('wheel', onWheel, { passive: false })
    return () => box.removeEventListener('wheel', onWheel)
    // These only read refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Back to fitting the window, round the middle of the view.
  const fitZoom = (): void => {
    settleZoom()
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
    stopFling()
    gesture.current = {
      kind: 'pinch',
      id,
      other,
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      zoom: zoomShown(),
      held: spotIn(x, y)
    }
  }

  const scrollFrom = (id: number, x: number, y: number, time: number): Gesture => ({
    kind: 'scroll',
    id,
    x,
    y,
    fromX: x,
    fromY: y,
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

  // Puts the live canvas in page `index`'s units, clipped to the page, and runs
  // `draw` on it.
  const onLive = (index: number, draw: (ctx: CanvasRenderingContext2D) => void): void => {
    const ctx = livePage(index)
    if (!ctx) return
    draw(ctx)
    // The clip and the rest, gone for the next draw.
    ctx.restore()
  }
  const livePage = (index: number): CanvasRenderingContext2D | null => {
    const ctx = context.current
    const rect = pageEls.current[index]?.getBoundingClientRect()
    const area = live.current?.getBoundingClientRect()
    if (!ctx || !rect || !area) return null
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
    return ctx
  }

  // Draws the stroke so far: the very outline it's saved with (outline), so the
  // pen lifting changes nothing. Each point's edges are settled once the point
  // after it comes; only the tip changes from one draw to the next. Exactly
  // through the points, with nothing smoothing it from behind, so the line is
  // right under the pen. One shape, filled once: themes' ink can be see-through.
  const drawLive = (stroke: Extract<Gesture, { kind: 'draw' }>): void =>
    onLive(stroke.page, (ctx) => {
      ctx.fillStyle = stroke.shown
      ctx.fill(new Path2D(outline(stroke.points, stroke.size)))
    })

  // The lasso so far, as a dashed line closing back to where it started.
  const drawLasso = (lasso: Extract<Gesture, { kind: 'lasso' }>): void =>
    onLive(lasso.page, (ctx) => {
      if (lasso.points.length < 2) return
      const perUnit = scale.get()
      ctx.lineWidth = 1.5 / perUnit
      ctx.setLineDash([6 / perUnit, 5 / perUnit])
      const colour = getComputedStyle(root.current ?? document.body).getPropertyValue(
        '--card-selected'
      )
      ctx.strokeStyle = colour.trim() || '#3b7dd8'
      ctx.beginPath()
      lasso.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      ctx.closePath()
      ctx.stroke()
    })

  // Adds where `event` is to the stroke, with the pressure it's drawn with. A
  // sample hardly any way from the last is left out: it's the pen's jitter, which
  // would twist the line's direction at its end, or (with the pen held still,
  // pressing) swell its width into a blob. A straight line just has its end moved.
  const addPoint = (
    stroke: Extract<Gesture, { kind: 'draw' }>,
    event: PointerEvent,
    // The pen lifting: its pressure's already gone, so the line keeps its width.
    lifting = false
  ): void => {
    const at = onPage(stroke.page, event.clientX, event.clientY)
    if (!at) return
    const { points, size } = stroke
    if (stroke.straight) {
      // Even all along: pressure would only make one end fatter than the other.
      const start = points[0] ?? [at[0], at[1], 0.5]
      let [x, y] = at
      const angle = (Math.atan2(y - start[1], x - start[0]) * 180) / Math.PI
      const off = (target: number): boolean =>
        Math.abs(((angle - target + 540) % 360) - 180) < SNAP_DEGREES
      if (off(0) || off(180)) y = start[1]
      else if (off(90) || off(-90)) x = start[0]
      stroke.points = points.length ? [start, [x, y, 0.5]] : [start]
      return
    }
    const before = points[points.length - 1] ?? null
    if (before && Math.hypot(at[0] - before[0], at[1] - before[1]) * scale.get() < MIN_STEP) {
      return
    }
    const raw = event.pointerType === 'pen' ? event.pressure : 0.5
    const pressure =
      lifting && before ? before[2] : pressureAt(before, at[0], at[1], raw, size, stroke.simulated)
    points.push([at[0], at[1], pressure])
  }

  // What's selected moved by (dx, dy), kept on its page.
  const keptOnPage = (strokes: Stroke[], dx: number, dy: number): number[] => {
    const box = boxOfAll(strokes)
    if (!box) return [0, 0]
    return [
      Math.max(-box.left, Math.min(PAGE_WIDTH - box.right, dx)),
      Math.max(-box.top, Math.min(PAGE_HEIGHT - box.bottom, dy))
    ]
  }

  // The top stroke near (clientX, clientY), on the page there.
  const strokeAt = (
    clientX: number,
    clientY: number,
    reach: number
  ): { page: number; stroke: Stroke; at: number[] } | null => {
    const page = pageAt(clientX, clientY)
    const at = page >= 0 && onPage(page, clientX, clientY)
    if (!at) return null
    const strokes = latest.current[page]?.strokes ?? []
    const radius = reach / scale.get()
    for (let i = strokes.length - 1; i >= 0; i--) {
      if (touches(strokes[i], at[0], at[1], radius)) return { page, stroke: strokes[i], at }
    }
    return null
  }

  // With the Select tool: starts moving the selected strokes if the pointer's on
  // them (or a stroke it picks up), or moving or resizing an image. False if
  // there's nothing there.
  const grab = (event: React.PointerEvent): boolean => {
    const reach = event.pointerType === 'touch' ? FINGER_REACH : STROKE_REACH
    const image = imageAt(event.clientX, event.clientY)
    if (image && image.corner !== null) return grabImage(event)
    // On (or in the box round) the strokes already selected.
    const selected = chosenOn(latest.current)
    const box = boxOfAll(selected)
    const on = chosen && onPage(chosen.page, event.clientX, event.clientY)
    const pad = reach / scale.get()
    if (chosen && box && on) {
      const inside =
        on[0] >= box.left - pad &&
        on[0] <= box.right + pad &&
        on[1] >= box.top - pad &&
        on[1] <= box.bottom + pad
      if (inside) {
        startMoving(event.pointerId, chosen.page, on)
        return true
      }
    }
    const found = strokeAt(event.clientX, event.clientY, reach)
    if (found) {
      setPicked(null)
      setChosen({ page: found.page, strokes: new Set([found.stroke]) })
      startMoving(event.pointerId, found.page, found.at)
      return true
    }
    if (image) {
      setChosen(null)
      return grabImage(event)
    }
    return false
  }

  const startMoving = (id: number, page: number, start: number[]): void => {
    gesture.current = { kind: 'strokes', id, page, start, dx: 0, dy: 0 }
  }

  // Puts the moved strokes where they were dragged to: one undo step.
  const finishMoving = (current: Extract<Gesture, { kind: 'strokes' }>): void => {
    setOffset(null)
    const selected = new Set(chosenOn(latest.current))
    if ((!current.dx && !current.dy) || !selected.size) return
    const page = latest.current[current.page]
    const movedTo = new Set<Stroke>()
    const strokes = page.strokes.map((stroke) => {
      if (!selected.has(stroke)) return stroke
      const moved = movedStroke(stroke, current.dx, current.dy)
      movedTo.add(moved)
      return moved
    })
    const all = latest.current.slice()
    all[current.page] = { ...page, strokes }
    setChosen({ page: current.page, strokes: movedTo })
    change(all)
  }

  // Puts `strokes` on top of page `index`, selected (with the Select tool, so they
  // can be moved straight away). One undo step.
  const addStrokes = (index: number, strokes: Stroke[]): void => {
    const all = latest.current.slice()
    while (all.length <= index) all.push(emptyPage())
    all[index] = { ...all[index], strokes: [...all[index].strokes, ...strokes] }
    setPicked(null)
    setChosen({ page: index, strokes: new Set(strokes) })
    if (tools.tool !== 'select') setTools({ ...tools, tool: 'select' })
    change(all)
  }

  // Copies the selected strokes: for Paste here or in another handwritten note, and
  // onto the system clipboard as an SVG.
  const copySelected = (): boolean => {
    const strokes = chosenOn(latest.current)
    if (!strokes.length) return false
    copy(strokes)
    navigator.clipboard?.writeText(strokesToText(strokes)).catch(() => {
      // Only Paste in Arbutus, then.
    })
    return true
  }

  // A copy of the selected strokes, a little down and to the right of them.
  const duplicateSelected = (): void => {
    const strokes = chosenOn(latest.current)
    if (!chosen || !strokes.length) return
    const [dx, dy] = keptOnPage(strokes, DUPLICATE_STEP, DUPLICATE_STEP)
    addStrokes(
      chosen.page,
      strokes.map((stroke) => movedStroke(stroke, dx, dy))
    )
  }

  // Pastes strokes centred on (clientX, clientY), or the middle of the view, kept
  // on the page there.
  const pasteStrokes = (strokes: Stroke[], clientX?: number, clientY?: number): void => {
    const centre = clientX === undefined ? viewCentre() : { x: clientX, y: clientY! }
    const anchor = centre && anchorAt(centre.x, centre.y)
    const box = boxOfAll(strokes)
    if (!anchor || !box) return
    const [dx, dy] = keptOnPage(
      strokes,
      anchor.x - (box.left + box.right) / 2,
      anchor.y - (box.top + box.bottom) / 2
    )
    addStrokes(
      anchor.page,
      strokes.map((stroke) => movedStroke(stroke, dx, dy))
    )
  }

  const cutSelected = (): void => {
    if (copySelected()) removePicked()
  }

  // Pasting images or copied strokes puts them in the middle of the view.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent): void => {
      if (event.defaultPrevented) return
      // Typing somewhere, like the search box: that's where the paste goes.
      const target = event.target as HTMLElement
      if (target.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target.tagName)) return
      const files = imageFiles(event.clipboardData?.files)
      const centre = viewCentre()
      if (!centre) return
      if (!files.length) {
        // Strokes copied from a handwritten note.
        const strokes = strokesFromText(event.clipboardData?.getData('text/plain') ?? '')
        if (!strokes) return
        event.preventDefault()
        pasteStrokes(strokes)
        return
      }
      event.preventDefault()
      addImages(files, centre.x, centre.y).catch(console.error)
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  })

  // Opens the menu at (clientX, clientY). With nothing selected, the stroke there
  // is selected first, so it's what the menu acts on.
  const openMenu = (clientX: number, clientY: number): void => {
    if (!chosenOn(latest.current).length) {
      const found = strokeAt(clientX, clientY, STROKE_REACH)
      if (found) {
        setPicked(null)
        setChosen({ page: found.page, strokes: new Set([found.stroke]) })
      }
    }
    setMenu({ x: clientX, y: clientY })
    // What Paste would put there, once the clipboard's been read (if this menu's
    // still the one open).
    readClipboard().then((clip) =>
      setMenu((open) =>
        open && open.x === clientX && open.y === clientY ? { ...open, clip } : open
      )
    )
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

  // Takes what's selected off the page: the selected image (its file stays until
  // the note is closed, so undo can bring it back), or the selected strokes.
  const removePicked = (): void => {
    const strokes = new Set(chosenOn(latest.current))
    if (chosen && strokes.size) {
      const page = latest.current[chosen.page]
      const all = latest.current.slice()
      all[chosen.page] = { ...page, strokes: page.strokes.filter((stroke) => !strokes.has(stroke)) }
      deselect()
      change(all)
      return
    }
    const page = picked && latest.current[picked.page]
    if (!picked || !page?.images[picked.index]) return
    const all = latest.current.slice()
    all[picked.page] = { ...page, images: page.images.filter((_, i) => i !== picked.index) }
    deselect()
    change(all)
  }
  const removePickedRef = useRef(removePicked)
  // What the keys do to selected strokes, as of the last render.
  const actionsRef = useRef({ copy: (): boolean => false, cut: () => {}, duplicate: () => {} })
  useEffect(() => {
    removePickedRef.current = removePicked
    actionsRef.current = { copy: copySelected, cut: cutSelected, duplicate: duplicateSelected }
  })

  // Delete or Backspace takes what's selected away; Escape lets go of it.
  const hasStrokes = tools.tool === 'select' && chosenOn(pages).length > 0
  const hasPick = tools.tool === 'select' && (picked !== null || hasStrokes)
  useEffect(() => {
    if (!hasPick) return
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement
      if (target.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target.tagName)) return
      const key = event.key.toLowerCase()
      if ((event.ctrlKey || event.metaKey) && ['c', 'x', 'd'].includes(key)) {
        // Ctrl+C copies, Ctrl+X cuts, Ctrl+D duplicates the selected strokes.
        event.preventDefault()
        const actions = actionsRef.current
        if (key === 'c') actions.copy()
        else if (key === 'x') actions.cut()
        else actions.duplicate()
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        removePickedRef.current()
      } else if (event.key === 'Escape') {
        // Rather than App's going up a level.
        event.preventDefault()
        setPicked(null)
        setChosen(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [hasPick])

  const onPointerDown = (event: React.PointerEvent): void => {
    const native = event.nativeEvent
    const target = event.currentTarget
    // A zoom still being shown as a picture is laid out first (unless this is the
    // second finger of the pinch that's doing it).
    if (gesture.current?.kind !== 'scroll' && gesture.current?.kind !== 'pinch') settleZoom()
    if (event.pointerType === 'touch') {
      // One finger scrolls, two pinch to zoom; a hand resting near the pen does nothing.
      const current = gesture.current
      if (event.timeStamp - penAt.current < PALM_MS) return
      if (current && current.kind !== 'scroll') return
      fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
      target.setPointerCapture(event.pointerId)
      if (current) return startPinch(current.id, event.pointerId)
      stopFling()
      // With the Select tool, a finger on what's selected, a stroke or an image
      // moves it; anywhere else, lets go of it and scrolls.
      if (tools.tool === 'select') {
        if (grab(event)) return
        deselect()
      }
      gesture.current = scrollFrom(event.pointerId, event.clientX, event.clientY, event.timeStamp)
      return
    }
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (event.pointerType === 'pen') {
      penAt.current = event.timeStamp
      // The pen wins over a hand that started scrolling or zooming first.
      const kind = gesture.current?.kind
      if (kind === 'scroll' || kind === 'pinch') {
        gesture.current = null
        settleZoom()
      }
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
    // With the Select tool: what's under the pen moves; anywhere else, a lasso
    // round strokes selects them. A tap with the pen's side button held opens the
    // menu instead.
    if (tools.tool === 'select') {
      if (event.pointerType === 'pen' && ((native.buttons & 2) !== 0 || event.button === 2)) {
        openMenu(event.clientX, event.clientY)
        return
      }
      if (grab(event)) return
      deselect()
      const at = page >= 0 && onPage(page, event.clientX, event.clientY)
      if (at) gesture.current = { kind: 'lasso', id: event.pointerId, page, points: [at] }
      return
    }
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
      color: tools.color,
      shown,
      // The width picked, made bigger or smaller by Settings.
      size: Math.round(tools.size * penScale * 100) / 100,
      simulated: event.pointerType !== 'pen',
      // The pen's side button (the barrel button: 2; the eraser's 32), or Shift.
      straight:
        event.pointerType === 'pen'
          ? (native.buttons & 2) !== 0 || event.button === 2
          : event.shiftKey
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
      previewZoom(current.zoom * spread, (a.x + b.x) / 2, (a.y + b.y) / 2, current.held)
      return
    }
    if (!current || current.id !== event.pointerId) return
    if (current.kind === 'image') return dragImage(current, event.clientX, event.clientY)
    if (current.kind === 'strokes') {
      const at = onPage(current.page, event.clientX, event.clientY)
      if (!at) return
      const [dx, dy] = keptOnPage(
        chosenOn(latest.current),
        at[0] - current.start[0],
        at[1] - current.start[1]
      )
      if (dx === current.dx && dy === current.dy) return
      Object.assign(current, { dx, dy })
      setOffset([dx, dy])
      return
    }
    if (current.kind === 'lasso') {
      const at = onPage(current.page, event.clientX, event.clientY)
      const lastAt = current.points[current.points.length - 1]
      if (!at || Math.hypot(at[0] - lastAt[0], at[1] - lastAt[1]) * scale.get() < 3) return
      current.points.push(at)
      drawLasso(current)
      return
    }
    // Every sample since the last frame, not just the latest, so fast strokes stay smooth.
    const samples = native.getCoalescedEvents?.() ?? []
    const all = samples.length ? samples : [native]
    if (current.kind === 'scroll') {
      const box = scroller.current
      if (!box) return
      box.scrollLeft -= event.clientX - current.x
      box.scrollTop -= event.clientY - current.y
      current.x = event.clientX
      current.y = event.clientY
      // How fast, measured over a while: two samples a hair apart would make a
      // small movement look like a huge speed, and fling the view miles.
      const dt = event.timeStamp - current.time
      if (dt >= FLING_SAMPLE_MS) {
        const speed = (moved: number): number =>
          Math.max(-FLING_MAX, Math.min(FLING_MAX, moved / dt))
        current.vx = 0.8 * speed(current.x - current.fromX) + 0.2 * current.vx
        current.vy = 0.8 * speed(current.y - current.fromY) + 0.2 * current.vy
        Object.assign(current, { fromX: current.x, fromY: current.y, time: event.timeStamp })
      }
    } else if (current.kind === 'erase') {
      for (const sample of all) erase(current, sample.clientX, sample.clientY)
    } else if (current.straight) {
      addPoint(current, native)
      drawLive(current)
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
    // The pinch is over: the pages laid out at the zoom it reached.
    settleZoom()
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
        // A slow frame carries on from where the last left off, not leaps ahead.
        const dt = Math.min(32, now - last)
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
      // Saved exactly as it was drawn: nothing about it changes as the pen lifts.
      // Only where the pen lifted is added (as wide as the line was), if the
      // system's ink trail already showed the line reaching it.
      if (!current.straight && presenter.current) addPoint(current, event.nativeEvent, true)
      const stroke = makeStroke(current.points, current.color, current.size, current.simulated)
      next[current.page] = { ...page, strokes: [...page.strokes, stroke] }
      change(next)
      clearLive()
    } else if (current.kind === 'strokes') {
      finishMoving(current)
    } else if (current.kind === 'lasso') {
      clearLive()
      if (current.points.length < 3) return
      const strokes = (latest.current[current.page]?.strokes ?? []).filter((stroke) =>
        inLasso(stroke, current.points)
      )
      if (strokes.length) setChosen({ page: current.page, strokes: new Set(strokes) })
    }
  }

  const onPointerCancel = (event: React.PointerEvent): void => {
    fingers.current.delete(event.pointerId)
    if (endPinch(event)) return
    if (gesture.current?.id !== event.pointerId) return
    gesture.current = null
    setOffset(null)
    clearLive()
  }

  if (read.error) return <p className="ink-error">{read.error}</p>

  // A blank page always waits after the last one written on.
  const last = pages[pages.length - 1]
  const shown = isBlank(last) ? pages : [...pages, BLANK]

  return (
    <div
      // Where the toolbar is (Settings), which the scroll rail and the pages make
      // room for.
      className={`ink-editor toolbar-${toolbarPlace}`}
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
        // With the Select tool, a right-click (or the pen's side button) opens the
        // menu.
        onContextMenu={(event) => {
          event.preventDefault()
          if (tools.tool === 'select') openMenu(event.clientX, event.clientY)
        }}
      >
        <div
          className="ink-pages"
          ref={pagesBox}
          style={{ '--ink-zoom': zoom } as React.CSSProperties}
        >
          {shown.map((page, index) => (
            <Page
              key={index}
              page={page}
              index={index}
              paper={paper}
              notePath={path}
              picked={hasPick && picked?.page === index ? picked.index : null}
              chosen={hasStrokes && chosen?.page === index ? chosen.strokes : null}
              offset={hasStrokes && chosen?.page === index ? offset : null}
              scale={scale}
              setElement={setPageEl}
            />
          ))}
        </div>
      </div>
      <canvas className="ink-live" ref={live} />
      <ScrollRail
        scroller={scroller}
        onGrab={settleZoom}
        onScroll={(through) => {
          const box = scroller.current
          if (box) box.scrollTop = through * (box.scrollHeight - box.clientHeight)
        }}
        pageCount={shown.length}
        pageNow={() => {
          const centre = viewCentre()
          return (centre && anchorAt(centre.x, centre.y)?.page) ?? 0
        }}
      />
      {menu && (
        <InkMenu
          x={menu.x}
          y={menu.y}
          selected={hasStrokes}
          paste={menu.clip === undefined ? 'checking' : (menu.clip?.kind ?? null)}
          onChoose={(action) => {
            setMenu(null)
            if (action === 'copy') copySelected()
            else if (action === 'cut') cutSelected()
            else if (action === 'duplicate') duplicateSelected()
            else if (action === 'delete') removePicked()
            else if (menu.clip?.kind === 'images') {
              addImages(menu.clip.files, menu.x, menu.y).catch(console.error)
            } else if (menu.clip?.kind === 'strokes')
              pasteStrokes(menu.clip.strokes, menu.x, menu.y)
          }}
        />
      )}
      <div
        className={`board-toolbars ink-toolbars at-${toolbarPlace}`}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div
          className="board-toolbar"
          role="toolbar"
          aria-label="Pen"
          aria-orientation={
            toolbarPlace === 'left' || toolbarPlace === 'right' ? 'vertical' : 'horizontal'
          }
        >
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
              deselect()
              setTools({ ...tools, tool: 'select' })
            }}
            aria-pressed={tools.tool === 'select'}
            title="Select: tap a stroke or image, or draw round strokes, to move or delete them"
          >
            Select
          </button>
          {hasPick && (
            <button
              className="nav-button wide"
              onClick={removePicked}
              title="Delete what's selected (Delete)"
            >
              Delete
            </button>
          )}
          <span className="board-toolbar-divider" />
          {/* In a row across; two to a row when the toolbar's upright. */}
          <div className="ink-swatches">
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
          </div>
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
              {/* Bigger and smaller with Settings' scale, but kept in proportion,
                  and between a speck and the button's size. */}
              <span style={{ width: size * 2 * dotScale, height: size * 2 * dotScale }} />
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
  // Which of its strokes are selected, if any, and how far they're being moved.
  chosen: Set<Stroke> | null
  offset: number[] | null
  scale: Scale
  setElement: (index: number, el: HTMLDivElement | null) => void
}

// One page, its images and its strokes. Only redrawn when what's on it, or the
// paper, or what's selected, changes.
const Page = memo(function Page({
  page,
  index,
  paper,
  notePath,
  picked,
  chosen,
  offset,
  scale,
  setElement
}: PageProps): React.JSX.Element {
  const rules = rulesOf(paper)
  const selected = picked === null ? null : page.images[picked]
  const moving = offset ? `translate(${offset[0]} ${offset[1]})` : undefined
  const box = chosen && boxOfAll(page.strokes.filter((stroke) => chosen.has(stroke)))
  return (
    // The page's box (sized by the zoom, and skipped by the browser while it's off
    // screen), and the drawing in it.
    <div className="ink-page" ref={(el) => setElement(index, el)}>
      <svg className="ink-sheet" viewBox={`0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}`}>
        <rect className="paper" width={PAGE_WIDTH} height={PAGE_HEIGHT} />
        {rules && <path className="rules" d={rules.d} strokeWidth={rules.width} />}
        {page.images.map((image, i) => (
          <InkPicture key={`${i} ${image.href}`} image={image} notePath={notePath} scale={scale} />
        ))}
        {page.strokes.map((stroke, i) => (
          <path
            key={i}
            d={stroke.d}
            fill={stroke.color}
            transform={chosen?.has(stroke) ? moving : undefined}
          />
        ))}
        {selected && <Selection image={selected} scale={scale} />}
        {box && <StrokesSelection box={box} transform={moving} scale={scale} />}
      </svg>
    </div>
  )
})

// The scroll rail's thumb is never shorter than this, so there's always enough of
// it to put a finger on (px).
const MIN_THUMB = 56

// A scroll bar for fingers and pens, down the right of a handwritten note: a wide
// thumb to drag, and anywhere else on the rail to jump there. While it's dragged,
// it says which page you're on.
function ScrollRail({
  scroller,
  onGrab,
  onScroll,
  pageNow,
  pageCount
}: {
  // What it scrolls; it only watches it, and says where to go (onScroll).
  scroller: React.RefObject<HTMLDivElement | null>
  // Called as the rail's taken hold of, before it scrolls anything.
  onGrab: () => void
  // Scrolls to `through` the way down, from 0 (the top) to 1 (the bottom).
  onScroll: (through: number) => void
  // Which page (from 0) is in the middle of the view.
  pageNow: () => number
  pageCount: number
}): React.JSX.Element {
  const rail = useRef<HTMLDivElement>(null)
  // The thumb's place and size on the rail (px), or null when everything fits.
  const [thumb, setThumb] = useState<{ top: number; height: number } | null>(null)
  // While it's dragged: where on the thumb it was taken hold of, and the page.
  const drag = useRef<number | null>(null)
  const [page, setPage] = useState<number | null>(null)

  // Follows the pages' scrolling and size, once a frame at most.
  useEffect(() => {
    const box = scroller.current
    const track = rail.current
    if (!box || !track) return
    let frame = 0
    const measure = (): void => {
      const room = track.clientHeight
      const { scrollTop, scrollHeight, clientHeight } = box
      if (scrollHeight <= clientHeight + 1 || !room) return setThumb(null)
      const height = Math.max(MIN_THUMB, (room * clientHeight) / scrollHeight)
      setThumb({ top: ((room - height) * scrollTop) / (scrollHeight - clientHeight), height })
    }
    const soon = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    soon()
    box.addEventListener('scroll', soon, { passive: true })
    const resize = new ResizeObserver(soon)
    resize.observe(box)
    if (box.firstElementChild) resize.observe(box.firstElementChild)
    return () => {
      cancelAnimationFrame(frame)
      box.removeEventListener('scroll', soon)
      resize.disconnect()
    }
  }, [scroller])

  // Scrolls so the thumb's top is at `top` on the rail.
  const scrollTo = (top: number): void => {
    const track = rail.current
    if (!track || !thumb) return
    const room = track.clientHeight - thumb.height
    onScroll(room > 0 ? Math.max(0, Math.min(1, top / room)) : 0)
    setPage(pageNow())
  }

  const onPointerDown = (event: React.PointerEvent): void => {
    const track = rail.current
    if (!track || !thumb || (event.pointerType === 'mouse' && event.button !== 0)) return
    event.preventDefault()
    onGrab()
    event.currentTarget.setPointerCapture(event.pointerId)
    const y = event.clientY - track.getBoundingClientRect().top
    // On the thumb: held where it was taken. Elsewhere: the thumb's middle jumps
    // to there, and is held by its middle.
    const onThumb = y >= thumb.top && y <= thumb.top + thumb.height
    drag.current = onThumb ? y - thumb.top : thumb.height / 2
    if (!onThumb) scrollTo(y - drag.current)
    setPage(pageNow())
  }

  const onPointerMove = (event: React.PointerEvent): void => {
    const track = rail.current
    if (drag.current === null || !track) return
    scrollTo(event.clientY - track.getBoundingClientRect().top - drag.current)
  }

  const letGo = (): void => {
    drag.current = null
    setPage(null)
  }

  return (
    <div
      className={thumb ? 'ink-rail' : 'ink-rail hidden'}
      ref={rail}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      aria-hidden="true"
    >
      {thumb && (
        <div
          className={page === null ? 'ink-rail-thumb' : 'ink-rail-thumb held'}
          style={{ top: thumb.top, height: thumb.height }}
        >
          {page !== null && (
            <span className="ink-rail-page">
              Page {page + 1} of {pageCount}
            </span>
          )}
        </div>
      )}
    </div>
  )
}

type MenuAction = 'copy' | 'cut' | 'duplicate' | 'paste' | 'delete'

// The Select tool's menu: what can be done with the selected strokes, and Paste
// (of whatever's on the clipboard: images, or strokes).
function InkMenu({
  x,
  y,
  selected,
  paste,
  onChoose
}: {
  x: number
  y: number
  selected: boolean
  // What Paste would put there: 'checking' while the clipboard's being read.
  paste: Clip['kind'] | 'checking' | null
  onChoose: (action: MenuAction) => void
}): React.JSX.Element {
  const pasteName = paste === 'images' ? 'Paste image here' : 'Paste here'
  const items: { action: MenuAction; name: string; keys: string; enabled: boolean }[] = [
    { action: 'copy', name: 'Copy', keys: 'Ctrl+C', enabled: selected },
    { action: 'cut', name: 'Cut', keys: 'Ctrl+X', enabled: selected },
    { action: 'duplicate', name: 'Duplicate', keys: 'Ctrl+D', enabled: selected },
    {
      action: 'paste',
      name: pasteName,
      keys: 'Ctrl+V',
      enabled: paste === 'images' || paste === 'strokes'
    },
    { action: 'delete', name: 'Delete', keys: 'Del', enabled: selected }
  ]
  // Kept on screen, near a right or bottom edge.
  const left = Math.min(x, window.innerWidth - 210)
  const top = Math.min(y, window.innerHeight - 230)
  return (
    <ul className="item-menu ink-menu" role="menu" style={{ left, top }}>
      {items.map(({ action, name, keys, enabled }) => (
        <li key={action}>
          <button
            role="menuitem"
            className={action === 'delete' ? 'danger' : undefined}
            disabled={!enabled}
            onClick={() => onChoose(action)}
          >
            {name}
            <span className="ink-menu-keys">{keys}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

// The box round the selected strokes, dashed, the same on screen at any zoom.
function StrokesSelection({
  box,
  transform,
  scale
}: {
  box: Stroke['box']
  transform: string | undefined
  scale: Scale
}): React.JSX.Element {
  const perUnit = useSyncExternalStore(scale.subscribe, scale.get)
  const pad = 4 / perUnit
  return (
    <g className="ink-selection strokes" strokeWidth={1.5 / perUnit} transform={transform}>
      <rect
        x={box.left - pad}
        y={box.top - pad}
        width={box.right - box.left + pad * 2}
        height={box.bottom - box.top + pad * 2}
        strokeDasharray={`${6 / perUnit} ${4 / perUnit}`}
      />
    </g>
  )
}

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
