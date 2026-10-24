import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
// The board's camera isn't saved; JSON Canvas has no place for it.
import { zoomAround, type Camera } from '../camera'
import type { GardenAccess } from '../editor/links'
import { folderOf, gardenUrl, seedName } from '../files'
import { CardMarkdown, CardTextEditor } from './CardText'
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
const MIN_ZOOM = 0.1
const MAX_ZOOM = 4
// Space left around the cards when fitting them in view.
const FIT_MARGIN = 48
// Images this far outside the view (as a share of its size) count as in view, so
// they're already sharp when panned to.
const VIEW_MARGIN = 0.25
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
  // `onMove` with how far it has travelled on screen.
  // `onEnd` is told whether the drag was cut short by a pinch.
  const track = (
    event: React.PointerEvent,
    onMove: (dx: number, dy: number) => void,
    onEnd?: (cancelled: boolean) => void
  ): void => {
    const { clientX: x0, clientY: y0, pointerId } = event
    const move = (pointer: PointerEvent): void => {
      if (pointer.pointerId === pointerId) onMove(pointer.clientX - x0, pointer.clientY - y0)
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
        if (!moved && !cancelled) setSelected([])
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

  // Click a card to select it (in select mode, or with Shift/Ctrl, it's added or
  // removed instead), then drag to move the whole selection; groups bring the
  // cards inside them. Dropped onto a group, cards go into it: it grows to fit.
  const startMove = (event: React.PointerEvent, id: string): void => {
    if (event.button !== 0) return
    // Grabbing a card's scrollbar scrolls it, rather than dragging the card.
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

    track(
      event,
      (screenDx, screenDy) => {
        const dx = Math.round(screenDx / zoom)
        const dy = Math.round(screenDy / zoom)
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
        // Part of the same undo step as the move.
        if (recorded) update((all) => growGroups(all, moving), false)
      }
    )
  }

  // Drag a card's corner to resize it. Images keep their shape.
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

    track(event, (screenDx, screenDy) => {
      const width = Math.max(MIN_CARD_SIZE, from.width + Math.round(screenDx / zoom))
      const height = isImage(from)
        ? Math.round((width * from.height) / from.width)
        : Math.max(MIN_CARD_SIZE, from.height + Math.round(screenDy / zoom))
      edit(id, { width, height }, !recorded)
      recorded = true
    })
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
  // swaps the character between its brackets, as in a note.
  const toggleTask = (id: string, offset: number): void => {
    const text = latest.current.find((node) => node.id === id)?.text ?? ''
    const marker = /\[( |x|X)\]/.exec(text.slice(offset))
    if (!marker) return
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

  // Paste an image anywhere while the board is open: it lands in the middle of the view.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent): void => {
      // Already handled: an image pasted into a text card being edited goes in the card.
      if (event.defaultPrevented) return
      const files = imagesIn(event.clipboardData?.files)
      if (files.length === 0 || !viewport.current) return
      event.preventDefault()
      const center = viewCenter()
      addImages(files, {
        x: center.x - NEW_IMAGE_SIZE / 2,
        y: center.y - NEW_IMAGE_SIZE / 2
      }).catch(console.error)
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
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      removeSelected()
    } else if (event.key === 'Escape') {
      setSelected([])
    }
  }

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
            onPointerDown={(event) => startMove(event, node.id)}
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
            <div className="card-resize" onPointerDown={(event) => startResize(event, node.id)} />
          </div>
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
        className="board-toolbar"
        onPointerDown={(event) => {
          event.stopPropagation()
          stopEditing()
        }}
      >
        <button className="nav-button wide" onClick={() => addText(viewCenter())} title="Add text">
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
