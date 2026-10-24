import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
// The board's camera isn't saved; JSON Canvas has no place for it.
import { zoomAround, type Camera } from '../camera'
import type { GardenAccess } from '../editor/links'
import { folderOf, gardenUrl, seedName } from '../files'
import ArrangeBar, { type Arrangement } from './ArrangeBar'
import { CardMarkdown, CardTextEditor } from './CardText'
import { today } from '../greenhouse/dates'
import { completeLine, uncompleteLine } from '../greenhouse/recurring'
import { THUMBNAIL_WIDTH, thumbnail } from '../thumbnails'
import { useAutosave } from '../useAutosave'

// A card on a board, as stored in JSON Canvas (jsoncanvas.org). Fields this editor
// doesn't use yet, like colours, are carried through untouched.
interface CanvasNode {
  id: string
  type: string // 'text' | 'file' | 'link' | 'group'
  x: number
  y: number
  width: number
  height: number
  text?: string
  file?: string
  url?: string
  label?: string
  [field: string]: unknown
}

interface CanvasFile {
  nodes?: CanvasNode[]
  edges?: unknown[]
  [field: string]: unknown
}

interface Point {
  x: number
  y: number
}

interface Box {
  x: number
  y: number
  width: number
  height: number
}

const IMAGE_FILE = /\.(png|jpe?g|gif|webp|svg|avif)$/i
const MIN_CARD_SIZE = 40
// New images are scaled so their longer side is at most this.
const NEW_IMAGE_SIZE = 320
const NEW_TEXT = { width: 260, height: 140 }
// Space a new group leaves around its cards; more at the top for the label.
const GROUP_PADDING = 40
// How far down and right each pasted or duplicated copy lands from the last.
const PASTE_STEP = 24
const MIN_ZOOM = 0.1
const MAX_ZOOM = 4
// Space left around the cards when fitting them in view.
const FIT_MARGIN = 48
// Images this far outside the view (as a share of its size) count as in view, so
// they're already sharp when panned to.
const VIEW_MARGIN = 0.25
// How close (in screen pixels) an edge or centre has to come to another card's to
// snap into line with it.
const SNAP_REACH = 8
// How many steps Ctrl+Z can go back.
const HISTORY_LIMIT = 200

function parse(content: string): CanvasFile | null {
  try {
    const data = JSON.parse(content.trim() || '{}')
    if (typeof data !== 'object' || data === null || Array.isArray(data)) return null
    if (data.nodes !== undefined && !Array.isArray(data.nodes)) return null
    return data
  } catch {
    return null
  }
}

// Cards copied from a board (copySelected), if that's what `text` is.
function canvasNodes(text: string): CanvasNode[] | null {
  const nodes = parse(text)?.nodes
  if (!nodes?.length) return null
  const valid = nodes.every(
    (node) =>
      typeof node === 'object' &&
      node !== null &&
      typeof node.id === 'string' &&
      typeof node.type === 'string' &&
      [node.x, node.y, node.width, node.height].every((value) => typeof value === 'number')
  )
  return valid ? nodes : null
}

const newId = (): string => crypto.randomUUID().replace(/-/g, '').slice(0, 16)
const clampZoom = (zoom: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
const isImage = (node: CanvasNode): boolean =>
  node.type === 'file' && IMAGE_FILE.test(node.file ?? '')

// True if `inner` lies entirely within `outer`.
const contains = (outer: Box, inner: Box): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height

const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

// The smallest box around all of `boxes`.
function bounds(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((box) => box.x))
  const y = Math.min(...boxes.map((box) => box.y))
  const right = Math.max(...boxes.map((box) => box.x + box.width))
  const bottom = Math.max(...boxes.map((box) => box.y + box.height))
  return { x, y, width: right - x, height: bottom - y }
}

// The space a group keeps around `box`: what it's wrapped to when made, and grown
// to when a card is put in it.
const padded = (box: Box): Box => ({
  x: box.x - GROUP_PADDING,
  y: box.y - GROUP_PADDING * 1.5,
  width: box.width + GROUP_PADDING * 2,
  height: box.height + GROUP_PADDING * 2.5
})

// The group `node` is over: the smallest one under its centre, leaving out any in
// `skip` (those moving with it).
function groupUnder(all: CanvasNode[], node: CanvasNode, skip: Set<string>): CanvasNode | null {
  const x = node.x + node.width / 2
  const y = node.y + node.height / 2
  const area = (box: Box): number => box.width * box.height
  const under = all.filter(
    (group) =>
      group.type === 'group' &&
      !skip.has(group.id) &&
      area(group) > area(node) &&
      contains(group, { x, y, width: 0, height: 0 })
  )
  return under.sort((a, b) => area(a) - area(b))[0] ?? null
}

// Grows each group that cards in `moved` were put into until they fit inside it,
// with room to spare. Groups only ever grow here.
function growGroups(all: CanvasNode[], moved: Set<string>): CanvasNode[] {
  const into = new Map<string, Box[]>()
  for (const node of all) {
    if (!moved.has(node.id)) continue
    const group = groupUnder(all, node, moved)
    if (group) into.set(group.id, [...(into.get(group.id) ?? []), padded(node)])
  }
  return all.map((node) => {
    const boxes = into.get(node.id)
    return boxes ? { ...node, ...bounds([node, ...boxes]) } : node
  })
}

// Lining cards up. A box's lines are its two edges and its centre, across (x) or
// down (y).
const linesX = (box: Box): number[] => [box.x, box.x + box.width / 2, box.x + box.width]
const linesY = (box: Box): number[] => [box.y, box.y + box.height / 2, box.y + box.height]

// The nudge that puts one of `mine` exactly on one of `theirs`: the smallest, as
// long as it's within `reach`. Zero when there's none.
function snapBy(mine: number[], theirs: number[], reach: number): number {
  let best = 0
  let closest = reach
  for (const line of mine) {
    for (const other of theirs) {
      if (Math.abs(other - line) <= closest) {
        closest = Math.abs(other - line)
        best = other - line
      }
    }
  }
  return best
}

// Tidying: finding the grid cards were roughly laid out in, and straightening it.

// Which band each box is in along one axis: rows (down, by y) or columns (across,
// by x), numbered from the top or left. A box joins the band before it when its
// middle is within half its size (or half the band's typical size, if smaller)
// of the band's middle.
function bands<T extends Box>(boxes: T[], axis: 'x' | 'y'): Map<T, number> {
  const size = (b: Box): number => (axis === 'x' ? b.width : b.height)
  const middle = (b: Box): number => (axis === 'x' ? b.x : b.y) + size(b) / 2
  const average = (band: T[], of: (b: Box) => number): number =>
    band.reduce((sum, b) => sum + of(b), 0) / band.length
  const index = new Map<T, number>()
  let band: T[] = []
  let number = -1
  for (const box of [...boxes].sort((a, b) => middle(a) - middle(b))) {
    const reach = band.length > 0 ? Math.min(size(box), average(band, size)) / 2 : 0
    if (band.length === 0 || Math.abs(middle(box) - average(band, middle)) > reach) {
      band = []
      number++
    }
    band.push(box)
    index.set(box, number)
  }
  return index
}

// The average space between neighbouring bands (rows or columns) as laid out now,
// never less than none. `of` is each box's band.
function averageGap<T extends Box>(of: Map<T, number>, axis: 'x' | 'y'): number {
  const start = (b: Box): number => (axis === 'x' ? b.x : b.y)
  const end = (b: Box): number => start(b) + (axis === 'x' ? b.width : b.height)
  const count = Math.max(-1, ...of.values()) + 1
  const gaps: number[] = []
  for (let band = 0; band + 1 < count; band++) {
    const here = [...of].filter(([, n]) => n === band).map(([b]) => b)
    const next = [...of].filter(([, n]) => n === band + 1).map(([b]) => b)
    if (here.length > 0 && next.length > 0) {
      gaps.push(Math.min(...next.map(start)) - Math.max(...here.map(end)))
    }
  }
  if (gaps.length === 0) return 0
  return Math.max(0, Math.round(gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length))
}

// Where each box goes to turn a rough grid into an exact one, keeping its shape:
// the same rows and columns (empty cells stay empty), each column as wide as its
// widest and each row as tall as its tallest, evenly spaced by the average of the
// gaps there are now, and starting from the same top-left corner. Boxes sit at
// the top left of their cell.
function tidyGrid<T extends Box>(boxes: T[]): Map<T, Point> {
  const rowOf = bands(boxes, 'y')
  const columnOf = bands(boxes, 'x')
  // Two in one cell (one roughly above the other within a row): the one further
  // right moves into the next column along.
  for (const row of new Set(rowOf.values())) {
    let last = -1
    for (const box of boxes.filter((b) => rowOf.get(b) === row).sort((a, b) => a.x - b.x)) {
      const column = Math.max(columnOf.get(box)!, last + 1)
      columnOf.set(box, column)
      last = column
    }
  }
  const across = averageGap(columnOf, 'x')
  const down = averageGap(rowOf, 'y')
  // Where each column and row starts.
  const starts = (
    of: Map<T, number>,
    size: (b: Box) => number,
    first: number,
    gap: number
  ): number[] => {
    const count = Math.max(...of.values()) + 1
    const at = [first]
    for (let band = 0; band + 1 < count; band++) {
      const sizes = [...of].filter(([, n]) => n === band).map(([b]) => size(b))
      at.push(at[band] + (sizes.length > 0 ? Math.max(...sizes) + gap : 0))
    }
    return at
  }
  const box = bounds(boxes)
  const columnX = starts(columnOf, (b) => b.width, box.x, across)
  const rowY = starts(rowOf, (b) => b.height, box.y, down)
  return new Map(boxes.map((b) => [b, { x: columnX[columnOf.get(b)!], y: rowY[rowOf.get(b)!] }]))
}

// A line drawn across the board where things line up: `at` on one axis, running
// `from`–`to` on the other.
interface Guide {
  axis: 'x' | 'y'
  at: number
  from: number
  to: number
}

// Guides for each of `box`'s lines (only those in `mineX` / `mineY`) that lines up
// with any of `others`, running from end to end of everything lined up on it.
function guidesFor(box: Box, mineX: number[], mineY: number[], others: Box[]): Guide[] {
  const guides: Guide[] = []
  const add = (axis: 'x' | 'y', at: number): void => {
    const lines = axis === 'x' ? linesX : linesY
    const lined = others.filter((other) => lines(other).some((line) => Math.abs(line - at) < 1))
    if (lined.length === 0 || guides.some((g) => g.axis === axis && g.at === at)) return
    const ends = [box, ...lined].flatMap((b) =>
      axis === 'x' ? [b.y, b.y + b.height] : [b.x, b.x + b.width]
    )
    guides.push({ axis, at, from: Math.min(...ends), to: Math.max(...ends) })
  }
  mineX.forEach((at) => add('x', at))
  mineY.forEach((at) => add('y', at))
  return guides
}

// True if the card text under `target` (drawn, or being edited) can still scroll by
// `deltaY`: down when there's more below, up when there's more above.
function canScroll(target: Element, deltaY: number): boolean {
  const scroller = target.closest<HTMLElement>('.card .cm-scroller, .card-markdown')
  if (!scroller || scroller.scrollHeight <= scroller.clientHeight) return false
  if (deltaY > 0) return scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 1
  return deltaY < 0 && scroller.scrollTop > 0
}

async function imageSize(file: File): Promise<{ width: number; height: number }> {
  try {
    const bitmap = await createImageBitmap(file)
    const size = { width: bitmap.width, height: bitmap.height }
    bitmap.close()
    return size
  } catch {
    // createImageBitmap can't read every format (SVG, for one).
    return { width: NEW_IMAGE_SIZE, height: NEW_IMAGE_SIZE }
  }
}

// The camera that shows every card, centred, never zoomed in past 100%.
function fitCamera(nodes: CanvasNode[], width: number, height: number): Camera {
  if (nodes.length === 0) return { x: width / 2, y: height / 2, zoom: 1 }
  const box = bounds(nodes)
  const zoom = clampZoom(
    Math.min(1, (width - 2 * FIT_MARGIN) / box.width, (height - 2 * FIT_MARGIN) / box.height)
  )
  return {
    x: (width - box.width * zoom) / 2 - box.x * zoom,
    y: (height - box.height * zoom) / 2 - box.y * zoom,
    zoom
  }
}

interface BoardEditorProps {
  path: string
  initialContent: string
  // The garden, for links in text cards.
  garden: GardenAccess
}

// Render with key={path}, like NoteEditor.
function BoardEditor({ path, initialContent, garden }: BoardEditorProps): React.JSX.Element {
  const file = useMemo(() => parse(initialContent), [initialContent])
  if (!file) {
    return <p className="hint">This board isn’t valid JSON Canvas, so it’s been left untouched.</p>
  }
  return <Board path={path} file={file} garden={garden} />
}

interface BoardProps {
  path: string
  file: CanvasFile
  garden: GardenAccess
}

function Board({ path, file, garden }: BoardProps): React.JSX.Element {
  const [nodes, setNodes] = useState<CanvasNode[]>(file.nodes ?? [])
  const [selected, setSelected] = useState<string[]>([])
  // The text card or group label being typed into.
  const [editing, setEditing] = useState<string | null>(null)
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 })
  // The board's size on screen, for knowing which cards are in view.
  const [size, setSize] = useState({ width: 0, height: 0 })
  // The selection box being dragged out, in viewport pixels.
  const [marquee, setMarquee] = useState<Box | null>(null)
  // Empty space is being dragged to pan (shows the grabbing cursor).
  const [panning, setPanning] = useState(false)
  // Select mode (toolbar): dragging empty space draws a selection box and tapping
  // cards adds or removes them. The touch-friendly way to do what Ctrl does.
  const [selectMode, setSelectMode] = useState(false)
  // Groups the cards being dragged would go into, if dropped now.
  const [dropInto, setDropInto] = useState<string[]>([])
  // What a card being moved or resized has snapped into line with.
  const [guides, setGuides] = useState<Guide[]>([])
  const latest = useRef(nodes)
  // Fingers on the board, in viewport pixels, and the pinch they started (if two).
  const touches = useRef(new Map<number, Point>())
  const pinch = useRef<{ distance: number; mid: Point; camera: Camera } | null>(null)
  // Stops whatever one-pointer drag is running (when a second finger turns it into a pinch).
  const cancelDrag = useRef<(() => void) | null>(null)
  // Earlier and undone versions of the cards, for Ctrl+Z / Ctrl+Y.
  const history = useRef<{ undo: CanvasNode[][]; redo: CanvasNode[][] }>({ undo: [], redo: [] })
  // Whether there's anything to undo or redo, for the toolbar buttons.
  const [canTravel, setCanTravel] = useState({ undo: false, redo: false })
  const syncHistory = (): void =>
    setCanTravel({
      undo: history.current.undo.length > 0,
      redo: history.current.redo.length > 0
    })
  // A card just created by Text or Group: finishing its first edit belongs to
  // the same undo step as creating it.
  const fresh = useRef<string | null>(null)
  // The cards last copied and how many times they've been pasted, so each paste
  // lands a step on from the one before.
  const pastes = useRef({ text: '', count: 0 })
  // What's being edited, for handlers that run before a re-render (the `editing`
  // state is for drawing), and whether this edit has made its undo step yet.
  const editingRef = useRef<string | null>(null)
  const typedOnce = useRef(false)
  const viewport = useRef<HTMLDivElement>(null)
  const save = useAutosave(path)

  const show = (next: CanvasNode[]): void => {
    latest.current = next
    setNodes(next)
    // A brand-new text card isn't written until it has some text, so leaving the
    // board (or the app) mid-way never saves an empty card.
    const keep = next.filter(
      (node) => !(node.id === fresh.current && node.type === 'text' && !node.text?.trim())
    )
    save(JSON.stringify({ ...file, nodes: keep, edges: file.edges ?? [] }, null, '\t') + '\n')
  }

  // Every change goes through here, so it's saved (nothing is written just by
  // opening) and can be undone. `record: false` folds it into the last undo step,
  // so a whole drag is one step rather than one per pixel.
  const update = (change: (nodes: CanvasNode[]) => CanvasNode[], record = true): void => {
    if (record) {
      history.current.undo.push(latest.current)
      if (history.current.undo.length > HISTORY_LIMIT) history.current.undo.shift()
      history.current.redo = []
      syncHistory()
    }
    show(change(latest.current))
  }

  // Steps back (or forward) through history. Selection keeps only cards that still exist.
  const travel = (from: 'undo' | 'redo'): void => {
    const to = from === 'undo' ? 'redo' : 'undo'
    const version = history.current[from].pop()
    if (!version) return
    history.current[to].push(latest.current)
    show(version)
    syncHistory()
    editingRef.current = null
    fresh.current = null
    setEditing(null)
    setSelected((ids) => ids.filter((id) => version.some((node) => node.id === id)))
  }

  const edit = (id: string, fields: Partial<CanvasNode>, record = true): void =>
    update((all) => all.map((node) => (node.id === id ? { ...node, ...fields } : node)), record)

  // Board coordinates for a point on screen.
  const toBoard = (clientX: number, clientY: number): Point => {
    const rect = viewport.current!.getBoundingClientRect()
    return {
      x: Math.round((clientX - rect.left - camera.x) / camera.zoom),
      y: Math.round((clientY - rect.top - camera.y) / camera.zoom)
    }
  }

  const viewCenter = (): Point => {
    const rect = viewport.current!.getBoundingClientRect()
    return toBoard(rect.left + rect.width / 2, rect.top + rect.height / 2)
  }

  const fit = (): void => {
    const rect = viewport.current!.getBoundingClientRect()
    setCamera(fitCamera(latest.current, rect.width, rect.height))
  }

  const zoomBy = (factor: number): void => {
    const rect = viewport.current!.getBoundingClientRect()
    setCamera((current) =>
      zoomAround(current, clampZoom(current.zoom * factor), rect.width / 2, rect.height / 2)
    )
  }

  useLayoutEffect(() => {
    const element = viewport.current!
    const observer = new ResizeObserver(() =>
      setSize({ width: element.clientWidth, height: element.clientHeight })
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // The part of the board on screen, plus a margin, in board coordinates.
  const view: Box = {
    x: (-camera.x - size.width * VIEW_MARGIN) / camera.zoom,
    y: (-camera.y - size.height * VIEW_MARGIN) / camera.zoom,
    width: (size.width * (1 + 2 * VIEW_MARGIN)) / camera.zoom,
    height: (size.height * (1 + 2 * VIEW_MARGIN)) / camera.zoom
  }

  // Open with every card in view, and focused so keys work straight away.
  useLayoutEffect(() => {
    fit()
    viewport.current?.focus()
  }, [])

  // Scroll pans; Ctrl + scroll (or a trackpad pinch) zooms towards the pointer.
  // Attached by hand because React's wheel listener can't preventDefault.
  useEffect(() => {
    const element = viewport.current!
    const onWheel = (event: WheelEvent): void => {
      // Over a card with more text than fits, scrolling scrolls the card, until it
      // reaches its end; then it pans the board again.
      if (!event.ctrlKey && canScroll(event.target as Element, event.deltaY)) return
      event.preventDefault()
      const rect = element.getBoundingClientRect()
      setCamera((current) =>
        event.ctrlKey
          ? zoomAround(
              current,
              clampZoom(current.zoom * Math.exp(-event.deltaY * 0.002)),
              event.clientX - rect.left,
              event.clientY - rect.top
            )
          : { ...current, x: current.x - event.deltaX, y: current.y - event.deltaY }
      )
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [])

  // Follows the pointer across the whole window until it's released, calling
  // `onMove` with how far it has travelled on screen (and the event, for keys held).
  // `onEnd` is told whether the drag was cut short by a pinch.
  const track = (
    event: React.PointerEvent,
    onMove: (dx: number, dy: number, pointer: PointerEvent) => void,
    onEnd?: (cancelled: boolean) => void
  ): void => {
    const { clientX: x0, clientY: y0, pointerId } = event
    const move = (pointer: PointerEvent): void => {
      if (pointer.pointerId === pointerId) {
        onMove(pointer.clientX - x0, pointer.clientY - y0, pointer)
      }
    }
    const finish = (cancelled: boolean): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      cancelDrag.current = null
      onEnd?.(cancelled)
    }
    const up = (pointer: PointerEvent): void => {
      if (pointer.pointerId === pointerId) finish(false)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    cancelDrag.current = () => finish(true)
  }

  // Two fingers pinch to zoom and drag to pan, wherever they land.
  const pinchOf = (): { distance: number; mid: Point } => {
    const [a, b] = [...touches.current.values()]
    return {
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    }
  }

  const trackTouch = (event: React.PointerEvent): void => {
    if (event.pointerType !== 'touch') return
    const rect = viewport.current!.getBoundingClientRect()
    touches.current.set(event.pointerId, {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top
    })
    if (touches.current.size === 2) {
      cancelDrag.current?.()
      setMarquee(null)
      pinch.current = { ...pinchOf(), camera }
    }
  }

  useEffect(() => {
    const move = (event: PointerEvent): void => {
      if (!touches.current.has(event.pointerId)) return
      const rect = viewport.current!.getBoundingClientRect()
      touches.current.set(event.pointerId, {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top
      })
      const start = pinch.current
      if (!start || touches.current.size < 2) return
      const now = pinchOf()
      const zoom = clampZoom((start.camera.zoom * now.distance) / start.distance)
      const scale = zoom / start.camera.zoom
      // Keep the board point that was under the fingers under them as they move.
      setCamera({
        zoom,
        x: now.mid.x - (start.mid.x - start.camera.x) * scale,
        y: now.mid.y - (start.mid.y - start.camera.y) * scale
      })
    }
    const lift = (event: PointerEvent): void => {
      touches.current.delete(event.pointerId)
      if (touches.current.size < 2) pinch.current = null
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', lift)
    window.addEventListener('pointercancel', lift)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', lift)
      window.removeEventListener('pointercancel', lift)
    }
  }, [])

  const addsToSelection = (event: React.PointerEvent): boolean =>
    selectMode || event.shiftKey || event.ctrlKey || event.metaKey

  // On empty space: drag to pan (a click without moving clears the selection), or
  // in select mode / with Ctrl or Shift, drag a box to add cards to the selection.
  // Either way, any card being edited is finished first.
  const startOnEmpty = (event: React.PointerEvent): void => {
    if (event.button !== 0 && event.button !== 1) return
    if (touches.current.size > 1) return
    stopEditing()
    if (event.button === 0 && addsToSelection(event)) {
      startSelecting(event)
      return
    }

    // Stops the middle button's autoscroll.
    if (event.button === 1) event.preventDefault()
    startPanning(event, () => setSelected([]))
  }

  // On a card: drag to pan, as on empty space (cards move by their grip), and a
  // click without moving selects it. In select mode / with Ctrl or Shift, it's
  // added to or removed from the selection instead.
  const startOnCard = (event: React.PointerEvent, id: string): void => {
    // The middle button pans from the board itself.
    if (event.button !== 0) return
    // Grabbing a card's scrollbar scrolls it, rather than panning.
    const target = event.target as HTMLElement
    if (target.clientWidth > 0 && event.nativeEvent.offsetX > target.clientWidth) {
      event.stopPropagation()
      return
    }
    event.stopPropagation()
    if (touches.current.size > 1) return
    // The card being edited keeps its own clicks (CardText.tsx), so a click that
    // gets here is somewhere else: that edit is done.
    stopEditing()
    if (addsToSelection(event)) {
      setSelected((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]))
      return
    }
    startPanning(event, () => setSelected([id]))
  }

  // Drags the board around under the pointer. `onClick` is for letting go without moving.
  const startPanning = (event: React.PointerEvent, onClick: () => void): void => {
    const start = camera
    let moved = false
    setPanning(true)
    track(
      event,
      (dx, dy) => {
        moved ||= Math.abs(dx) + Math.abs(dy) > 3
        setCamera({ ...start, x: start.x + dx, y: start.y + dy })
      },
      (cancelled) => {
        setPanning(false)
        if (!moved && !cancelled) onClick()
      }
    )
  }

  const startSelecting = (event: React.PointerEvent): void => {
    const base = selected
    const rect = viewport.current!.getBoundingClientRect()
    const x0 = event.clientX - rect.left
    const y0 = event.clientY - rect.top
    const view = camera

    track(
      event,
      (dx, dy) => {
        const box = {
          x: Math.min(x0, x0 + dx),
          y: Math.min(y0, y0 + dy),
          width: Math.abs(dx),
          height: Math.abs(dy)
        }
        setMarquee(box)
        // The same box on the board. Cards it touches are picked; groups only
        // when it covers them, so a box drawn inside a group doesn't pick the group.
        const onBoard = {
          x: (box.x - view.x) / view.zoom,
          y: (box.y - view.y) / view.zoom,
          width: box.width / view.zoom,
          height: box.height / view.zoom
        }
        const hit = latest.current
          .filter((node) =>
            node.type === 'group' ? contains(onBoard, node) : overlaps(onBoard, node)
          )
          .map((node) => node.id)
        setSelected([...new Set([...base, ...hit])])
      },
      () => setMarquee(null)
    )
  }

  // Grab a card's grip to move it, along with the rest of the selection if it's
  // selected (in select mode, or with Shift/Ctrl, it's added or removed instead);
  // groups bring the cards inside them. Dropped onto a group, cards go into it: it
  // grows to fit.
  const startMove = (event: React.PointerEvent, id: string): void => {
    if (event.button !== 0) return
    event.stopPropagation()
    if (touches.current.size > 1) return
    stopEditing()
    if (addsToSelection(event)) {
      setSelected((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]))
      return
    }

    const selection = selected.includes(id) ? selected : [id]
    setSelected(selection)
    const groups = latest.current.filter(
      (node) => selection.includes(node.id) && node.type === 'group'
    )
    const startOf = new Map(
      latest.current
        .filter(
          (node) => selection.includes(node.id) || groups.some((group) => contains(group, node))
        )
        .map((node) => [node.id, node])
    )
    const moving = new Set(startOf.keys())
    const zoom = camera.zoom
    let recorded = false
    // What it lines up with: cards in view that aren't moving with it. Groups line
    // up with groups too, but cards only with cards, so a card never snaps onto a
    // group's edge (where the group would then grow around it).
    const movesGroup = groups.length > 0
    const others = latest.current.filter(
      (node) =>
        !moving.has(node.id) && overlaps(view, node) && (movesGroup || node.type !== 'group')
    )
    const start = bounds([...startOf.values()])
    const reach = SNAP_REACH / zoom

    track(
      event,
      (screenDx, screenDy, pointer) => {
        let dx = screenDx / zoom
        let dy = screenDy / zoom
        // Alt places it freely.
        if (!pointer.altKey) {
          const free = { ...start, x: start.x + dx, y: start.y + dy }
          dx += snapBy(linesX(free), others.flatMap(linesX), reach)
          dy += snapBy(linesY(free), others.flatMap(linesY), reach)
        }
        dx = Math.round(dx)
        dy = Math.round(dy)
        const placed = { ...start, x: start.x + dx, y: start.y + dy }
        setGuides(pointer.altKey ? [] : guidesFor(placed, linesX(placed), linesY(placed), others))
        update(
          (all) =>
            all.map((node) => {
              const from = startOf.get(node.id)
              return from ? { ...node, x: from.x + dx, y: from.y + dy } : node
            }),
          !recorded
        )
        recorded = true
        const targets = latest.current
          .filter((node) => moving.has(node.id))
          .map((node) => groupUnder(latest.current, node, moving)?.id)
        setDropInto([...new Set(targets.filter((id) => id !== undefined))])
      },
      () => {
        setDropInto([])
        setGuides([])
        // Part of the same undo step as the move.
        if (recorded) update((all) => growGroups(all, moving), false)
      }
    )
  }

  // Drag a card's corner to resize it. Images keep their shape. The right and
  // bottom edges snap into line with other cards (groups with groups); Alt doesn't.
  const startResize = (event: React.PointerEvent, id: string): void => {
    if (event.button !== 0) return
    event.stopPropagation()
    if (touches.current.size > 1) return
    if (editingRef.current !== id) stopEditing()
    if (!selected.includes(id)) setSelected([id])
    const from = latest.current.find((node) => node.id === id)
    if (!from) return
    const zoom = camera.zoom
    let recorded = false
    const others = latest.current.filter(
      (node) =>
        node.id !== id &&
        overlaps(view, node) &&
        (node.type === 'group') === (from.type === 'group')
    )
    const reach = SNAP_REACH / zoom

    track(
      event,
      (screenDx, screenDy, pointer) => {
        let right = from.x + from.width + screenDx / zoom
        let bottom = from.y + from.height + screenDy / zoom
        if (!pointer.altKey) {
          right += snapBy([right], others.flatMap(linesX), reach)
          bottom += snapBy([bottom], others.flatMap(linesY), reach)
        }
        const width = Math.max(MIN_CARD_SIZE, Math.round(right - from.x))
        const height = isImage(from)
          ? Math.round((width * from.height) / from.width)
          : Math.max(MIN_CARD_SIZE, Math.round(bottom - from.y))
        edit(id, { width, height }, !recorded)
        recorded = true
        const box = { x: from.x, y: from.y, width, height }
        setGuides(
          pointer.altKey
            ? []
            : guidesFor(box, [box.x + width], isImage(from) ? [] : [box.y + height], others)
        )
      },
      () => setGuides([])
    )
  }

  const addText = (at: Point): void => {
    const node: CanvasNode = {
      id: newId(),
      type: 'text',
      text: '',
      x: at.x - NEW_TEXT.width / 2,
      y: at.y - NEW_TEXT.height / 2,
      ...NEW_TEXT
    }
    stopEditing()
    // Made inside a group, it's in that group.
    update((all) => growGroups([...all, node], new Set([node.id])))
    fresh.current = node.id
    setSelected([node.id])
    startEditing(node.id)
  }

  // Wraps a group around the selected cards. Needs two or more, so a group can't be
  // wrapped again and again around itself.
  const addGroup = (): void => {
    const cards = latest.current.filter((node) => selected.includes(node.id))
    if (cards.length < 2) return
    const node: CanvasNode = {
      id: newId(),
      type: 'group',
      label: 'Group',
      ...padded(bounds(cards))
    }
    stopEditing()
    update((all) => [...all, node])
    fresh.current = node.id
    setSelected([node.id])
    startEditing(node.id)
  }

  // Starts typing into a text card or group label, ending any other edit first.
  const startEditing = (id: string): void => {
    if (editingRef.current && editingRef.current !== id) stopEditing()
    editingRef.current = id
    typedOnce.current = false
    setEditing(id)
  }

  // Every change lands in the card as it's typed, so nothing can be lost however
  // editing ends. One editing session is one undo step (for a brand-new card, part
  // of the step that created it).
  const typed = (id: string, fields: Partial<CanvasNode>): void => {
    const record = fresh.current !== id && !typedOnce.current
    typedOnce.current = true
    edit(id, fields, record)
  }

  // Ends editing: clicking away, Escape, or focus leaving the board. Safe to call
  // more than once. A text card left empty is removed; a brand-new one as if it
  // had never been made.
  const stopEditing = (): void => {
    const id = editingRef.current
    if (!id) return
    editingRef.current = null
    const node = latest.current.find((candidate) => candidate.id === id)
    const isFresh = fresh.current === id
    fresh.current = null
    setEditing(null)
    viewport.current?.focus()

    if (node?.type === 'text' && !(node.text ?? '').trim()) {
      // A brand-new card goes back to how the board was before it, so a group
      // that grew to take it shrinks back too.
      const before = isFresh ? history.current.undo.pop() : undefined
      if (before) {
        show(before)
        syncHistory()
      } else {
        update(
          (all) => all.filter((candidate) => candidate.id !== id),
          !isFresh && !typedOnce.current
        )
      }
      setSelected([])
    }
  }

  // Ticks or unticks the task in a text card whose list item starts at `offset`:
  // swaps the character between its brackets, as in a note (and a recurring task
  // ticked off gets its next one on the line above).
  const toggleTask = (id: string, offset: number): void => {
    const text = latest.current.find((node) => node.id === id)?.text ?? ''
    const marker = /\[( |x|X)\]/.exec(text.slice(offset))
    if (!marker) return
    const lineStart = text.lastIndexOf('\n', offset - 1) + 1
    const lineEnd = text.indexOf('\n', offset) < 0 ? text.length : text.indexOf('\n', offset)
    const line = text.slice(lineStart, lineEnd)
    const changed =
      marker[1] === ' ' ? completeLine(line, today())?.join('\n') : uncompleteLine(line)
    if (changed) {
      edit(id, { text: text.slice(0, lineStart) + changed + text.slice(lineEnd) })
      return
    }
    const at = offset + marker.index + 1
    edit(id, { text: text.slice(0, at) + (marker[1] === ' ' ? 'x' : ' ') + text.slice(at + 1) })
  }

  const removeSelected = (): void => {
    if (selected.length === 0) return
    // Removes the cards only; image files stay in the garden, and a group's cards
    // stay where they are.
    update((all) => all.filter((node) => !selected.includes(node.id)))
    setSelected([])
  }

  // What the selection arranges: its cards and groups, but not cards inside a
  // selected group (they go wherever it goes).
  const arrangeable = (all: CanvasNode[]): CanvasNode[] => {
    const picked = all.filter((node) => selected.includes(node.id))
    const groups = picked.filter((node) => node.type === 'group')
    return picked.filter(
      (node) => !groups.some((group) => group.id !== node.id && contains(group, node))
    )
  }

  // Lines up, spaces out, sizes or tidies the selection (ArrangeBar), within the
  // box around it, as one undo step.
  const arrange = (how: Arrangement): void => {
    const all = latest.current
    const items = arrangeable(all)
    if (items.length < 2) return
    const box = bounds(items)
    // Where each thing goes, and its size.
    const to = new Map<string, Box>()
    if (how === 'width' || how === 'height') {
      // All as wide (or tall) as the biggest; images keep their shape.
      const wide = how === 'width'
      const target = Math.max(...items.map((item) => (wide ? item.width : item.height)))
      for (const item of items) {
        let { width, height } = item
        if (wide) width = target
        else height = target
        if (isImage(item) && wide) height = Math.round((target * item.height) / item.width)
        if (isImage(item) && !wide) width = Math.round((target * item.width) / item.height)
        to.set(item.id, { x: item.x, y: item.y, width, height })
      }
    } else if (how === 'tidy') {
      // The grid they're roughly in already, made exact.
      for (const [item, at] of tidyGrid(items)) to.set(item.id, { ...item, ...at })
    } else if (how === 'across' || how === 'down') {
      if (items.length < 3) return
      // Same order as now, the first and last where they are, equal gaps between.
      const across = how === 'across'
      const start = (b: Box): number => (across ? b.x : b.y)
      const size = (b: Box): number => (across ? b.width : b.height)
      const sorted = [...items].sort((a, b) => start(a) - start(b))
      const used = sorted.reduce((sum, item) => sum + size(item), 0)
      const gap = (size(box) - used) / (sorted.length - 1)
      let at = start(box)
      for (const item of sorted) {
        to.set(item.id, across ? { ...item, x: Math.round(at) } : { ...item, y: Math.round(at) })
        at += size(item) + gap
      }
    } else {
      for (const item of items) {
        const at = { x: item.x, y: item.y, width: item.width, height: item.height }
        if (how === 'left') at.x = box.x
        if (how === 'centre') at.x = Math.round(box.x + (box.width - item.width) / 2)
        if (how === 'right') at.x = box.x + box.width - item.width
        if (how === 'top') at.y = box.y
        if (how === 'middle') at.y = Math.round(box.y + (box.height - item.height) / 2)
        if (how === 'bottom') at.y = box.y + box.height - item.height
        to.set(item.id, at)
      }
    }
    // How far each thing moves; a group takes what's inside it along.
    const by = new Map<string, Point>()
    for (const item of items) {
      const at = to.get(item.id)!
      const step = { x: at.x - item.x, y: at.y - item.y }
      by.set(item.id, step)
      if (item.type !== 'group') continue
      for (const node of all) {
        if (node.id !== item.id && !by.has(node.id) && contains(item, node)) by.set(node.id, step)
      }
    }
    // Cards that end up in a group make it grow to fit, as when dragged there.
    update((nodes) =>
      growGroups(
        nodes.map((node) => {
          const step = by.get(node.id)
          if (!step) return node
          const size = to.get(node.id)
          return {
            ...node,
            x: node.x + step.x,
            y: node.y + step.y,
            ...(size && { width: size.width, height: size.height })
          }
        }),
        new Set(by.keys())
      )
    )
  }

  // Saves image files next to the board and adds a card for each, cascading from `at`.
  const addImages = async (files: File[], at: Point): Promise<void> => {
    const boardName = seedName(path.split('/').pop() ?? 'board')
    const added: CanvasNode[] = []
    for (const [index, image] of files.entries()) {
      // Pasted screenshots all arrive as "image.png"; name those after the board.
      const name = image.name && image.name !== 'image.png' ? image.name : `${boardName}.png`
      const saved = await window.api.attach(
        folderOf(path),
        name,
        new Uint8Array(await image.arrayBuffer())
      )
      const { width, height } = await imageSize(image)
      const scale = Math.min(1, NEW_IMAGE_SIZE / Math.max(width, height))
      added.push({
        id: newId(),
        type: 'file',
        file: saved,
        x: at.x + index * 24,
        y: at.y + index * 24,
        width: Math.max(MIN_CARD_SIZE, Math.round(width * scale)),
        height: Math.max(MIN_CARD_SIZE, Math.round(height * scale))
      })
    }
    update((all) => [...all, ...added])
    setSelected(added.map((node) => node.id))
  }

  const imagesIn = (list: FileList | undefined | null): File[] =>
    [...(list ?? [])].filter((item) => item.type.startsWith('image/'))

  // The selection, and everything inside any group in it.
  const copiedNodes = (): CanvasNode[] => {
    const groups = latest.current.filter(
      (node) => selected.includes(node.id) && node.type === 'group'
    )
    return latest.current.filter(
      (node) => selected.includes(node.id) || groups.some((group) => contains(group, node))
    )
  }

  // Puts the selection on the clipboard as JSON Canvas, the same as a board file,
  // so it's readable wherever it's pasted. False if there's nothing to copy.
  const copySelected = (): boolean => {
    const copied = copiedNodes()
    if (copied.length === 0) return false
    const text = JSON.stringify({ nodes: copied, edges: [] }, null, '\t')
    navigator.clipboard.writeText(text).catch(console.error)
    pastes.current = { text, count: 0 }
    return true
  }

  // Adds copies of `copied`, `count` steps down and to the right of where they
  // were, or around the middle of the view if that's off screen. They come in
  // selected, and a group they land in grows to take them.
  const addCopies = (copied: CanvasNode[], count: number): void => {
    const box = bounds(copied)
    const onScreen: Box = {
      x: -camera.x / camera.zoom,
      y: -camera.y / camera.zoom,
      width: size.width / camera.zoom,
      height: size.height / camera.zoom
    }
    let dx = PASTE_STEP * count
    let dy = PASTE_STEP * count
    if (!overlaps(onScreen, { ...box, x: box.x + dx, y: box.y + dy })) {
      const centre = viewCenter()
      dx = Math.round(centre.x - box.width / 2 - box.x) + PASTE_STEP * (count - 1)
      dy = Math.round(centre.y - box.height / 2 - box.y) + PASTE_STEP * (count - 1)
    }
    const copies = copied.map((node) => ({ ...node, id: newId(), x: node.x + dx, y: node.y + dy }))
    stopEditing()
    update((all) => growGroups([...all, ...copies], new Set(copies.map((node) => node.id))))
    setSelected(copies.map((node) => node.id))
  }

  const duplicateSelected = (): void => {
    const copied = copiedNodes()
    if (copied.length > 0) addCopies(copied, 1)
  }

  // Pasting while the board is open: copied cards come back as copies; an image
  // lands in the middle of the view; other text becomes a new text card there.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent): void => {
      // Already handled: an image pasted into a text card being edited goes in the card.
      if (event.defaultPrevented || !viewport.current) return
      // Typing somewhere, like a group's name: that's where the paste goes.
      const target = event.target as HTMLElement
      if (target.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target.tagName)) return
      const center = viewCenter()
      const files = imagesIn(event.clipboardData?.files)
      if (files.length > 0) {
        event.preventDefault()
        addImages(files, {
          x: center.x - NEW_IMAGE_SIZE / 2,
          y: center.y - NEW_IMAGE_SIZE / 2
        }).catch(console.error)
        return
      }
      const text = event.clipboardData?.getData('text/plain') ?? ''
      if (!text.trim()) return
      event.preventDefault()
      const copied = canvasNodes(text)
      if (copied) {
        // Pasting the same cards again steps each copy on from the last.
        if (pastes.current.text !== text) pastes.current = { text, count: 0 }
        addCopies(copied, ++pastes.current.count)
        return
      }
      const card: CanvasNode = {
        id: newId(),
        type: 'text',
        text,
        x: Math.round(center.x - NEW_TEXT.width / 2),
        y: Math.round(center.y - NEW_TEXT.height / 2),
        ...NEW_TEXT
      }
      stopEditing()
      update((all) => growGroups([...all, card], new Set([card.id])))
      setSelected([card.id])
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  })

  const onKeyDown = (event: React.KeyboardEvent): void => {
    const key = event.key.toLowerCase()
    const command = event.ctrlKey || event.metaKey
    // preventDefault also stops Electron's own Edit menu from handling these.
    if (command && key === 'z') {
      event.preventDefault()
      travel(event.shiftKey ? 'redo' : 'undo')
    } else if (command && key === 'y') {
      event.preventDefault()
      travel('redo')
    } else if (command && key === 'a') {
      event.preventDefault()
      setSelected(latest.current.map((node) => node.id))
    } else if (command && key === 'c') {
      if (copySelected()) event.preventDefault()
    } else if (command && key === 'x') {
      // Takes away just what was copied: unlike Delete, a group goes with its cards.
      const copied = new Set(copiedNodes().map((node) => node.id))
      if (copySelected()) {
        event.preventDefault()
        update((all) => all.filter((node) => !copied.has(node.id)))
        setSelected([])
      }
    } else if (command && key === 'd') {
      event.preventDefault()
      duplicateSelected()
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      removeSelected()
    } else if (event.key === 'Escape' && (selected.length > 0 || selectMode)) {
      // Clears the selection first; with nothing to clear, Escape goes up a level (App).
      event.preventDefault()
      setSelected([])
      setSelectMode(false)
    }
  }

  const arrangeCount = arrangeable(nodes).length

  // Groups sit behind everything else.
  const ordered = [...nodes].sort((a, b) => Number(b.type === 'group') - Number(a.type === 'group'))

  return (
    <div
      ref={viewport}
      className={['board', panning && 'panning', selectMode && 'selecting']
        .filter(Boolean)
        .join(' ')}
      tabIndex={0}
      style={
        {
          '--board-x': `${camera.x}px`,
          '--board-y': `${camera.y}px`,
          '--board-zoom': camera.zoom
        } as React.CSSProperties
      }
      onPointerDownCapture={trackTouch}
      onPointerDown={startOnEmpty}
      onDoubleClick={(event) => {
        if (event.target === event.currentTarget) addText(toBoard(event.clientX, event.clientY))
      }}
      onKeyDown={onKeyDown}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        const files = imagesIn(event.dataTransfer.files)
        if (files.length === 0) return
        event.preventDefault()
        addImages(files, toBoard(event.clientX, event.clientY)).catch(console.error)
      }}
    >
      <div
        className="board-world"
        style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})` }}
      >
        {ordered.map((node) => (
          <div
            key={node.id}
            className={[
              'card',
              `card-${node.type}`,
              isImage(node) && 'card-image',
              selected.includes(node.id) && 'selected',
              dropInto.includes(node.id) && 'drop-target'
            ]
              .filter(Boolean)
              .join(' ')}
            style={{ left: node.x, top: node.y, width: node.width, height: node.height }}
            onPointerDown={(event) => startOnCard(event, node.id)}
            onDoubleClick={(event) => {
              event.stopPropagation()
              // Inside a group but not on its name: a new card, in the group.
              if (
                node.type === 'group' &&
                !(event.target as Element).closest('.card-group-label')
              ) {
                addText(toBoard(event.clientX, event.clientY))
              } else if (node.type === 'text' || node.type === 'group') {
                startEditing(node.id)
              }
            }}
          >
            <CardContent
              node={node}
              editing={editing === node.id}
              zoom={camera.zoom}
              inView={overlaps(view, node)}
              onType={(fields) => typed(node.id, fields)}
              onDone={stopEditing}
              boardPath={path}
              garden={garden}
              onToggleTask={(offset) => toggleTask(node.id, offset)}
            />
            <div
              className="card-grip"
              title="Drag to move"
              onPointerDown={(event) => startMove(event, node.id)}
              onDoubleClick={(event) => event.stopPropagation()}
            />
            <div className="card-resize" onPointerDown={(event) => startResize(event, node.id)} />
          </div>
        ))}
        {guides.map((guide) => (
          <div
            key={guide.axis + guide.at}
            className="board-guide"
            style={
              guide.axis === 'x'
                ? {
                    left: guide.at - 0.5 / camera.zoom,
                    top: guide.from,
                    width: 1 / camera.zoom,
                    height: guide.to - guide.from
                  }
                : {
                    top: guide.at - 0.5 / camera.zoom,
                    left: guide.from,
                    height: 1 / camera.zoom,
                    width: guide.to - guide.from
                  }
            }
          />
        ))}
      </div>

      {marquee && (
        <div
          className="board-marquee"
          style={{
            left: marquee.x,
            top: marquee.y,
            width: marquee.width,
            height: marquee.height
          }}
        />
      )}

      {nodes.length === 0 && (
        <p className="board-empty">Drop or paste images, or double-click to write.</p>
      )}

      <div
        className="board-toolbars"
        onPointerDown={(event) => {
          event.stopPropagation()
          stopEditing()
        }}
      >
        {arrangeCount >= 2 && (
          <div className="board-toolbar" role="toolbar" aria-label="Arrange the selection">
            <ArrangeBar count={arrangeCount} onArrange={arrange} />
          </div>
        )}
        <div className="board-toolbar">
          <button
            className="nav-button wide"
            onClick={() => addText(viewCenter())}
            title="Add text"
          >
            Text
          </button>
          <button
            className="nav-button wide"
            onClick={addGroup}
            disabled={selected.length < 2}
            title={
              selected.length < 2
                ? 'Select two or more cards to group them (Select, or Ctrl-click / Ctrl-drag)'
                : 'Group the selected cards'
            }
          >
            Group
          </button>
          <button
            className={selectMode ? 'nav-button wide active' : 'nav-button wide'}
            onClick={() => setSelectMode(!selectMode)}
            aria-pressed={selectMode}
            title="Select mode: drag a box or tap cards to select several (Ctrl does this too)"
          >
            Select
          </button>
          <button
            className="nav-button wide"
            onClick={duplicateSelected}
            disabled={selected.length === 0}
            title="Duplicate the selected cards (Ctrl+D). Ctrl+C and Ctrl+V copy and paste them."
          >
            Duplicate
          </button>
          <button
            className="nav-button wide"
            onClick={removeSelected}
            disabled={selected.length === 0}
            title="Delete the selected cards (Delete)"
          >
            Delete
          </button>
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
          <button className="nav-button" onClick={() => zoomBy(1 / 1.25)} title="Zoom out">
            −
          </button>
          <span className="board-zoom">{Math.round(camera.zoom * 100)}%</span>
          <button className="nav-button" onClick={() => zoomBy(1.25)} title="Zoom in">
            +
          </button>
          <button className="nav-button wide" onClick={fit} title="Fit everything in view">
            Fit
          </button>
        </div>
      </div>
    </div>
  )
}

interface CardContentProps {
  node: CanvasNode
  editing: boolean
  // The board's zoom and whether the card is on screen (near enough), so images
  // know whether they need to be full size.
  zoom: number
  inView: boolean
  // While editing: each change as it's typed, then done (Escape, Enter, or focus
  // leaving the board). The board ends editing itself when you click elsewhere.
  onType: (fields: Partial<CanvasNode>) => void
  onDone: () => void
  // For text cards, which are markdown (CardText.tsx).
  boardPath: string
  garden: GardenAccess
  onToggleTask: (offset: number) => void
}

function CardContent({
  node,
  editing,
  zoom,
  inView,
  onType,
  onDone,
  boardPath,
  garden,
  onToggleTask
}: CardContentProps): React.JSX.Element {
  if (isImage(node)) {
    // Full size only on screen, and drawn wider than the small copy.
    const full = inView && node.width * zoom * window.devicePixelRatio > THUMBNAIL_WIDTH
    return <BoardImage file={node.file!} full={full} />
  }

  if (node.type === 'text') {
    return editing ? (
      <CardTextEditor
        boardPath={boardPath}
        text={node.text ?? ''}
        garden={garden}
        onChange={(text) => onType({ text })}
        onDone={onDone}
      />
    ) : (
      <CardMarkdown
        boardPath={boardPath}
        text={node.text ?? ''}
        garden={garden}
        onToggleTask={onToggleTask}
      />
    )
  }

  if (node.type === 'group') {
    return editing ? (
      <input
        className="card-group-label editing"
        defaultValue={node.label ?? ''}
        placeholder="Group name"
        autoFocus
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => onType({ label: event.currentTarget.value || undefined })}
        // Typing shouldn't drag the group, and keys like Delete act on the text.
        onPointerDown={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === 'Enter' || event.key === 'Escape') onDone()
        }}
        onBlur={onDone}
      />
    ) : (
      <div className="card-group-label">{node.label}</div>
    )
  }

  return <div className="card-label">{node.url ?? node.file?.split('/').pop()}</div>
}

// An image card: a small copy (thumbnails.ts) unless `full`, when it's on screen
// and zoomed in far enough to see the difference. The full image is swapped in
// only once it's decoded, so zooming in never flashes an empty card.
function BoardImage({ file, full: wantFull }: { file: string; full: boolean }): React.JSX.Element {
  const url = gardenUrl(file)
  const [small, setSmall] = useState<{ url: string; src: string } | null>(null)
  const [fullReady, setFullReady] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    thumbnail(url).then((src) => live && setSmall({ url, src }))
    return () => {
      live = false
    }
  }, [url])

  useEffect(() => {
    if (!wantFull) return
    let live = true
    const image = new Image()
    image.src = url
    image.decode().then(
      () => live && setFullReady(url),
      () => live && setFullReady(url) // Let the <img> show whatever went wrong.
    )
    // Zoomed out or off screen: back to the small copy, stopping a load still under
    // way, and letting the full image go. Coming back decodes it afresh first.
    return () => {
      live = false
      image.src = ''
      setFullReady(null)
    }
  }, [url, wantFull])

  const src = wantFull && fullReady === url ? url : small?.url === url ? small.src : null
  return src ? <img src={src} alt="" draggable={false} /> : <></>
}

export default BoardEditor
