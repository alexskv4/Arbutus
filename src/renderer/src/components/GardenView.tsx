import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import type { TreeNode } from '../../../shared/types'
import { IDENTITY, wheelZoom, zoomAround, type Camera } from '../camera'
import { messageOf } from '../errors'
import { handOff, takeHandoff } from '../zoom'
import { growth, seedName, seedVariant } from '../files'
import { GREENHOUSE } from '../greenhouse/habits'
import ConfirmDialog from './ConfirmDialog'
import {
  COBBLE_TILE,
  COBBLES,
  GRAVEL,
  GRAVEL_TILE,
  pathSegments,
  pathSteps,
  pathStrips,
  pathWidth,
  type Step,
  type Strip
} from '../paths'

// How far the garden may be scaled to fit the screen: up for a sparse garden,
// down for a crowded one. Past MIN_ZOOM it scrolls instead.
const MAX_ZOOM = 6
const MIN_ZOOM = 0.5
// Width-to-height ratio every bed aims for when it wraps.
const BED_ASPECT = 1.5

interface Size {
  width: number
  height: number
}

// Where flex-wrap would put the items if the bed were `maxWidth` wide: the size of the result.
function wrapAt(items: Size[], gap: number, maxWidth: number): Size {
  let width = 0
  let height = 0
  let rowWidth = 0
  let rowHeight = 0
  for (const item of items) {
    if (rowWidth > 0 && rowWidth + gap + item.width > maxWidth) {
      height += rowHeight + gap
      rowWidth = 0
      rowHeight = 0
    }
    rowWidth += (rowWidth > 0 ? gap : 0) + item.width
    rowHeight = Math.max(rowHeight, item.height)
    width = Math.max(width, rowWidth)
  }
  return { width, height: height + rowHeight }
}

// Picks a width for a bed's wrapping: every possible first row is tried, and the
// result closest to BED_ASPECT wins.
function bestWidth(items: Size[], gap: number): number {
  let best = Infinity
  let bestScore = Infinity
  let firstRow = -gap
  for (const item of items) {
    firstRow += gap + item.width
    const box = wrapAt(items, gap, firstRow)
    const score = Math.abs(Math.log(box.width / box.height / BED_ASPECT))
    if (score < bestScore) {
      bestScore = score
      best = box.width
    }
  }
  return best
}

// Gives every bed a width worked out from its own contents alone, so a plot wraps
// the same way whether it's drawn small inside its parent or zoomed in to fill the view.
// Must run at zoom 1: text doesn't scale exactly with zoom, so everything is turned
// into fixed pixel widths here, which do.
function packBeds(garden: HTMLElement): void {
  // Plot names don't size their plot by themselves (see .plot-name); pin each to its
  // natural width instead. And its height: text's height doesn't scale exactly with
  // zoom either, which would shift everything below it, and so the paths, a little
  // differently in each view.
  for (const label of garden.querySelectorAll<HTMLElement>('.plot-name')) {
    const text = label.firstElementChild?.getBoundingClientRect().width ?? 0
    label.style.minWidth = `${Math.ceil(text)}px`
    label.style.removeProperty('height')
    label.style.height = `${Math.ceil(label.getBoundingClientRect().height)}px`
  }

  const beds = [...garden.querySelectorAll<HTMLElement>('.bed')]
  for (const bed of beds) bed.style.removeProperty('width')

  // Innermost first, so each plot already has its final size when its parent is packed.
  for (const bed of beds.reverse()) {
    const gap = parseFloat(getComputedStyle(bed).columnGap) || 0
    const items = bedItems(bed).map((child) => child.getBoundingClientRect())
    if (items.length === 0) continue
    // Half a gap of slack soaks up border rounding at other zooms, but is too
    // small to let another item onto a row.
    bed.style.width = `${Math.ceil(bestWidth(items, gap) + gap / 2)}px`
  }
}

// What grows in a bed: its seeds and plots, not the paths drawn behind them.
const bedItems = (bed: HTMLElement): HTMLElement[] =>
  [...bed.children].filter((child): child is HTMLElement => !child.classList.contains('bed-paths'))

// A bed's paths: its paved strips, the stepping stones along them, the line down
// their middle (an SVG path), and the room round it they reach into.
interface BedPathsLaid {
  strips: Strip[]
  steps: Step[]
  lane: string
  pad: Pad
  size: Size
}

// A plot's room round its bed and its way in (see layPaths), by folder, as last
// laid out in its parent's view.
const doors = new Map<string, { pad: Pad; entrance: number }>()

// An empty plot has nothing in it to line its view up with its parent's. So going
// into one remembers where the plot was on screen, and coming back out, the parent
// lines the plot up with that (as moved by the camera since). The view itself
// starts unmoved: it's only a hint.
let enteredEmpty: { path: string; rect: DOMRect } | null = null

// The cobbled paths each bed needs (paths.ts), by the folder it shows, worked out
// from where everything is at the garden's fitted zoom. offset* measure in the
// garden's own (unzoomed) pixels, the same units the paths are drawn in. `view` is
// the plot being shown ('' for the whole garden).
function layPaths(garden: HTMLElement, view: string): Map<string, BedPathsLaid> {
  const laid = new Map<string, BedPathsLaid>()
  for (const bed of garden.querySelectorAll<HTMLElement>('.bed')) {
    const folder = bed.dataset.bed ?? ''
    const plot = bed.parentElement?.classList.contains('plot') ? bed.parentElement : null
    const size = { width: bed.offsetWidth, height: bed.offsetHeight }
    const gap = parseFloat(getComputedStyle(bed).columnGap) || 0
    // The room round the bed the paths reach into, and the way in: the plot's gate,
    // the middle of the plot round the bed, from the bed's left edge (not always
    // the middle of the bed: a long name can widen a plot). The whole garden has
    // no way in: its paths just join its plots.
    let pad: Pad = { left: 0, right: 0, bottom: 0 }
    let entrance: number | undefined
    if (plot) {
      // Inside its outline, which is drawn over the edge of its padding (see .plot).
      const around = getComputedStyle(plot)
      const frame = parseFloat(around.getPropertyValue('--frame')) || 0
      pad = {
        left: (parseFloat(around.paddingLeft) || 0) - frame,
        right: (parseFloat(around.paddingRight) || 0) - frame,
        bottom: (parseFloat(around.paddingBottom) || 0) - frame
      }
      entrance = plot.clientWidth / 2 - bed.offsetLeft
      doors.set(folder, { pad, entrance })
    } else if (view !== '') {
      // A plot's own view: laid out as it was inside the plot, so its paths don't
      // change on the way in or out. Never seen in its parent: the theme's padding,
      // and a gate in the middle.
      const plotPadding = parseFloat(getComputedStyle(garden).getPropertyValue('--plot-padding'))
      const even = Number.isNaN(plotPadding) ? 0 : plotPadding
      const door = doors.get(folder) ?? {
        pad: { left: even, right: even, bottom: even },
        entrance: size.width / 2
      }
      pad = door.pad
      entrance = door.entrance
    }
    const segments = pathSegments({
      ...size,
      gap,
      pad,
      entrance,
      items: bedItems(bed).map((item) => ({
        x: item.offsetLeft,
        y: item.offsetTop,
        width: item.offsetWidth,
        height: item.offsetHeight,
        plot: item.classList.contains('plot')
      }))
    })
    if (segments.length > 0) {
      const across = pathWidth(gap)
      laid.set(folder, {
        strips: pathStrips(segments, across),
        steps: pathSteps(segments, across),
        lane: segments.map(({ x1, y1, x2, y2 }) => `M${x1} ${y1}L${x2} ${y2}`).join(''),
        pad,
        size
      })
    }
  }
  return laid
}

interface Pad {
  left: number
  right: number
  bottom: number
}

interface GardenViewProps {
  nodes: TreeNode[]
  // The theme, which sets plot padding and fences: the garden is laid out again for it.
  theme: string
  // The plot being shown. '' is the whole garden.
  path: string
  onOpen: (path: string) => void
  onOpenPlot: (path: string) => void
  // The free camera zoomed far into a plot, or far back out of this one.
  onDive: (path: string) => void
  onClimb: () => void
  // Reorganising. Each rejects with a message to show if it can't be done.
  onMove: (path: string, toFolder: string) => Promise<void>
  onRename: (path: string, name: string) => Promise<void>
  onTrash: (path: string) => Promise<void>
}

// Something being dragged to a new plot, and where the pointer is.
interface Dragging {
  path: string
  name: string
  x: number
  y: number
}

// The right-click menu for a seed or plot.
interface ItemMenu {
  path: string
  kind: 'seed' | 'plot'
  x: number
  y: number
}

const folderOf = (path: string): string => path.split('/').slice(0, -1).join('/')

// A plot about to go to the Recycle Bin with things still in it, awaiting a yes.
interface Confirming {
  path: string
  name: string
  plants: number
  plots: number
}

function findNode(nodes: TreeNode[], path: string): TreeNode | null {
  for (const node of nodes) {
    if (node.path === path) return node
    if (path.startsWith(node.path + '/')) return findNode(node.children ?? [], path)
  }
  return null
}

// Everything growing in a plot, however deep: plants (trees and boards) and plots.
function countInside(node: TreeNode): { plants: number; plots: number } {
  let plants = 0
  let plots = 0
  for (const child of node.children ?? []) {
    if (child.kind === 'folder') {
      const inner = countInside(child)
      plants += inner.plants
      plots += 1 + inner.plots
    } else {
      plants++
    }
  }
  return { plants, plots }
}

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`

// Zooming in until a plot covers this much of the screen's width or height dives into it.
const DIVE_AT = 0.9
// Zooming out until what's in this plot covers less than this much of the screen
// climbs to the parent: soon, so its neighbours begin fading back in straight away.
// (Measured on screen, not by zoom: a view just climbed to is filling the screen, so
// it never climbs again at once, all the way up.)
const CLIMB_AT = 0.7
// As the plot being zoomed into grows from this much of the screen to FADE_TO, the
// rest of the view fades away (and back, zooming out), gone just before the dive, so
// the change of view is seamless. A plot this big already at rest starts from there.
const FADE_FROM = 0.5
const FADE_TO = DIVE_AT - 0.05

// Panning, rather than zooming, out of a plot slides into its neighbour. Once less
// than SLIDE_CLIMB_AT of what's in the plot is on screen (or the middle of the
// screen is off it), it climbs to the parent.
// There the plot nearest the middle of the screen shows, and the others show as
// they come about as near: a plot only SLIDE_AT as near as the nearest (or as near
// as the next one was on climbing out, if that's nearer) doesn't show at all. Once
// all the others are that far behind, the nearest is dived into.
const SLIDE_CLIMB_AT = 0.7
const SLIDE_AT = 0.4

// How far the free camera can zoom, relative to the fitted garden.
const CAMERA_MIN_ZOOM = 0.3
const CAMERA_MAX_ZOOM = 8
const clampCamera = (zoom: number): number =>
  Math.min(CAMERA_MAX_ZOOM, Math.max(CAMERA_MIN_ZOOM, zoom))
// A press that moves further than this is a pan, not a click.
const DRAG_THRESHOLD = 4

interface Point {
  x: number
  y: number
}

// Whether everything in the view, together, now covers less than `fraction` of the
// screen's width and height.
function shrunkBelow(area: HTMLElement, fraction: number): boolean {
  const bed = area.querySelector('.garden > .bed')?.getBoundingClientRect()
  const view = area.getBoundingClientRect()
  if (!bed || view.width === 0) return false
  return Math.max(bed.width / view.width, bed.height / view.height) < fraction
}

// How much of `box` is on screen, out of as much of it as could be: all of it, or
// for something bigger than the screen, a screenful.
function coverage(box: DOMRect, view: DOMRect): number {
  const w = Math.max(0, Math.min(box.right, view.right) - Math.max(box.left, view.left))
  const h = Math.max(0, Math.min(box.bottom, view.bottom) - Math.max(box.top, view.top))
  const most = Math.min(box.width * box.height, view.width * view.height)
  return most === 0 ? 0 : (w * h) / most
}

// Sliding between plots: which of `boxes` is nearest the middle of the screen, and
// how near each is next to it (1 for the nearest itself, towards 0 far behind it),
// with the nearest of the rest. Measured in each plot's own half-widths and
// half-heights, so a big plot isn't further off just for being big.
function nearness(
  boxes: DOMRect[],
  view: DOMRect
): { nearest: number; near: number[]; next: number } {
  const x = view.left + view.width / 2
  const y = view.top + view.height / 2
  const far = boxes.map((b) =>
    Math.hypot(
      (b.left + b.width / 2 - x) / Math.max(1, b.width / 2),
      (b.top + b.height / 2 - y) / Math.max(1, b.height / 2)
    )
  )
  const nearest = far.indexOf(Math.min(...far))
  const near = far.map((d) => (d === 0 ? 1 : far[nearest] / d))
  const next = Math.max(0, ...near.filter((_, i) => i !== nearest))
  return { nearest, near, next }
}

const contains = (box: DOMRect, x: number, y: number): boolean =>
  x >= box.left && x <= box.right && y >= box.top && y <= box.bottom

// A plot the camera can go into, zooming or sliding: any but the greenhouse's,
// which is only a way to the greenhouse (by clicking it), not a plot to be in.
const canEnter = (item: Element): item is HTMLElement =>
  item.classList.contains('plot') && !item.classList.contains('greenhouse-plot')

// Eases 0..1 in and out; anything outside is clamped.
function smooth(t: number): number {
  const c = Math.min(1, Math.max(0, t))
  return c * c * (3 - 2 * c)
}

// How far apart two fingers are, and the point midway between them.
function fingersApart(touches: Map<number, Point>): { distance: number; mid: Point } {
  const [a, b] = [...touches.values()]
  return {
    distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
    mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  }
}

// The home screen: every folder is a plot, every note a seed inside it. The garden
// is fitted to the screen, and a free camera (pan and zoom) sits on top of that.
function GardenView({
  nodes,
  theme,
  path,
  onOpen,
  onOpenPlot,
  onDive,
  onClimb,
  onMove,
  onRename,
  onTrash
}: GardenViewProps): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState<Dragging | null>(null)
  const [menu, setMenu] = useState<ItemMenu | null>(null)
  // What's being renamed. Plots are renamed in their label; seeds have no visible
  // name, so theirs gets a box at (x, y).
  const [renaming, setRenaming] = useState<{
    path: string
    kind: 'seed' | 'plot'
    x: number
    y: number
  } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<Confirming | null>(null)
  const viewport = useRef<HTMLDivElement>(null)
  // Carries the camera's transform, between the viewport and the fitted garden.
  const lens = useRef<HTMLDivElement>(null)
  const [camera, setCamera] = useState<Camera>(IDENTITY)
  // The stone paths between plots, by the folder each bed shows (layPaths).
  const [paths, setPaths] = useState<ReturnType<typeof layPaths>>(new Map())
  // The seed whose name is showing, and the point just above it.
  const [label, setLabel] = useState<{ name: string; x: number; y: number } | null>(null)
  // Set once a press has moved far enough to be a pan, so its click is swallowed.
  const dragged = useRef(false)
  // Fingers on the garden, in viewport pixels, and the pinch they started (if two).
  const touches = useRef(new Map<number, Point>())
  const pinch = useRef<{ distance: number; mid: Point; camera: Camera } | null>(null)
  // The one finger left on the glass after a pinch, panning on from where it is.
  const afterPinch = useRef<{ id: number; from: Point; camera: Camera } | null>(null)
  // Stops whatever a press started (a pan, or dragging a seed), when a second
  // finger turns it into a pinch.
  const cancelPress = useRef<(() => void) | null>(null)
  // The camera as it is now, for gestures starting between renders.
  const cameraNow = useRef(camera)
  useLayoutEffect(() => {
    cameraNow.current = camera
  }, [camera])
  // Where the zoom is aimed (the cursor, or the middle of a pinch), in viewport
  // pixels; null means the middle of the view.
  const focus = useRef<Point | null>(null)
  // The zoom this view started at. Diving needs more than this, climbing much less,
  // so arriving in a view never sets off another dive or climb straight away.
  const baseline = useRef(1)
  // A dive or climb is under way: don't start another.
  const navigating = useRef(false)
  // A new view has just been laid out. The first look at the camera after that
  // still sees the previous view's zoom, which would look like a dive, so it's
  // skipped. (Only that one: the zoom carries straight on into the new view.)
  const settling = useRef(false)
  // This view was climbed to by panning out of one of its plots: it's on its way
  // sideways, to whichever plot slides into the middle of the screen (see SLIDE_*).
  // `from` is the plot it came out of. Set on the first look: `at`, how near the
  // others must come to show (SLIDE_AT, or a little nearer than the next was on
  // arriving); `back`, how far the rest must fall behind to dive back into `from`.
  const sliding = useRef<{
    from: string
    start: { at: number; back: number } | null
  } | null>(null)
  const slideNext = useRef<string | null>(null)
  // The zoom at the last look at the camera, to tell a pan (same zoom) from a zoom.
  const lastZoom = useRef(1)
  // How much of this view's contents were on screen when it was arrived at or last
  // zoomed, and whether they were under the middle of the screen: panning from there
  // is what can slide off to a neighbour.
  const startCoverage = useRef<{ onScreen: number; overIt: boolean } | null>(null)

  // Scale the garden to fill the area: a few plots get big, a crowded garden shrinks
  // to fit. CSS zoom re-lays it out, so it stays crisp. Done without the camera's
  // transform, which would otherwise throw the measurements off.
  useLayoutEffect(() => {
    // No garden in an empty plot, just a hint: nothing to fit, but its camera still
    // starts afresh, or the dive that brought it here never finishes.
    const garden = ref.current
    const area = viewport.current
    const layer = lens.current
    if (!area || !layer) return

    const unmoved = (measure: () => void): void => {
      const transform = layer.style.transform
      layer.style.transform = 'none'
      measure()
      layer.style.transform = transform
    }

    const fitsAt = (zoom: number): boolean => {
      garden?.style.setProperty('zoom', String(zoom))
      return area.scrollHeight <= area.clientHeight && area.scrollWidth <= area.clientWidth
    }

    const fit = (): void => {
      if (!garden || fitsAt(MAX_ZOOM)) return
      // Binary search for the largest zoom that still fits; MIN_ZOOM if nothing does.
      let low = MIN_ZOOM
      let high = MAX_ZOOM
      for (let i = 0; i < 8; i++) {
        const mid = (low + high) / 2
        if (fitsAt(mid)) low = mid
        else high = mid
      }
      fitsAt(low)
    }

    // Pack at normal size so measurements are in plain CSS pixels, then scale to fit.
    // A new view starts unmoved, unless the camera dived or climbed here: then it
    // starts lined up with what was on screen.
    let start = IDENTITY
    unmoved(() => {
      if (garden) {
        garden.style.setProperty('zoom', '1')
        packBeds(garden)
        fit()
        // After fitting: text doesn't scale exactly with zoom, so plots' heights shift
        // a little, and the paths must meet the gates where they actually are.
        setPaths(layPaths(garden, path))
      }
      const handoff = takeHandoff()
      const target = handoff && area.querySelector(handoff.selector)?.getBoundingClientRect()
      if (handoff && target) {
        const view = area.getBoundingClientRect()
        const zoom = handoff.rect.width / target.width
        start = {
          zoom,
          x: handoff.rect.left - view.left - zoom * (target.left - view.left),
          y: handoff.rect.top - view.top - zoom * (target.top - view.top)
        }
      }
    })
    settling.current = true
    setCamera(start)
    cameraNow.current = start
    baseline.current = start.zoom
    lastZoom.current = start.zoom
    sliding.current = slideNext.current === null ? null : { from: slideNext.current, start: null }
    slideNext.current = null
    startCoverage.current = null
    focus.current = null
    // Mid-gesture (a pinch that dived or climbed): it carries on from here, in this
    // view's own camera, rather than from the zoom it started at in the last one.
    if (pinch.current && touches.current.size >= 2) {
      pinch.current = { ...fingersApart(touches.current), camera: start }
    }
    if (afterPinch.current) {
      const finger = touches.current.get(afterPinch.current.id)
      if (finger) afterPinch.current = { ...afterPinch.current, from: finger, camera: start }
    }
    if (!garden) return
    // Re-fit on the next frame: doing it inside the observer callback makes it complain.
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() =>
        unmoved(() => {
          fit()
          setPaths(layPaths(garden, path))
        })
      )
    })
    observer.observe(area)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [nodes, theme, path])

  // Scroll pans; Ctrl + scroll (or a trackpad pinch) zooms towards the pointer.
  // Attached by hand because React's wheel listener can't preventDefault.
  useEffect(() => {
    const element = viewport.current!
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault()
      setLabel(null)
      const rect = element.getBoundingClientRect()
      focus.current = { x: event.clientX - rect.left, y: event.clientY - rect.top }
      setCamera((current) =>
        event.ctrlKey
          ? zoomAround(
              current,
              clampCamera(current.zoom * wheelZoom(event.deltaY)),
              event.clientX - rect.left,
              event.clientY - rect.top
            )
          : { ...current, x: current.x - event.deltaX, y: current.y - event.deltaY }
      )
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [])

  // Runs a reorganising action; if it can't be done, says why for a few seconds.
  const attempt = (action: Promise<void>): void => {
    action.catch((error) => {
      setProblem(messageOf(error))
      setTimeout(() => setProblem(null), 4000)
    })
  }

  // Where a dragged item would land at a point on screen: the innermost plot under
  // the pointer, or this view's own plot over empty space. Null where it can't go:
  // onto itself, inside itself, or back where it already is.
  const dropTargetAt = (x: number, y: number, item: string): string | null => {
    const under = document.elementFromPoint(x, y)
    if (!under || !viewport.current?.contains(under)) return null
    const plot = under.closest<HTMLElement>('.plot')
    const target = plot?.dataset.path ?? path
    if (target === item || target.startsWith(item + '/') || target === folderOf(item)) return null
    return target
  }

  const highlight = useRef<Element | null>(null)
  const showDropTarget = (target: string | null): void => {
    highlight.current?.classList.remove('drop-target')
    highlight.current =
      target === null
        ? null
        : target === path
          ? viewport.current
          : viewport.current!.querySelector(`.plot[data-path="${CSS.escape(target)}"]`)
    highlight.current?.classList.add('drop-target')
  }

  // Dragging a seed, or a plot by its name, moves it to whichever plot it's dropped on.
  // A press that doesn't move is still a click (open the seed, rename the plot).
  const startItemDrag = (event: React.PointerEvent, item: HTMLElement, name: string): void => {
    const itemPath = item.dataset.path!
    const { clientX: x0, clientY: y0, pointerId } = event
    let target: string | null = null
    let started = false
    const move = (pointer: PointerEvent): void => {
      if (pointer.pointerId !== pointerId) return
      if (!started && Math.hypot(pointer.clientX - x0, pointer.clientY - y0) < DRAG_THRESHOLD) {
        return
      }
      started = true
      dragged.current = true
      setLabel(null)
      setDragging({ path: itemPath, name, x: pointer.clientX, y: pointer.clientY })
      target = dropTargetAt(pointer.clientX, pointer.clientY, itemPath)
      showDropTarget(target)
    }
    // Without a pointer: called off (a second finger made it a pinch), so nothing moves.
    const end = (pointer?: PointerEvent): void => {
      if (pointer && pointer.pointerId !== pointerId) return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      cancelPress.current = null
      showDropTarget(null)
      setDragging(null)
      if (started && target !== null && pointer?.type === 'pointerup') {
        attempt(onMove(itemPath, target))
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    cancelPress.current = () => end()
  }

  // Drag anywhere to pan. A press that doesn't move is still a click on a seed or plot.
  // Pressing on a seed or a plot's name drags that instead.
  const startPan = (event: React.PointerEvent): void => {
    if ((event.button !== 0 && event.button !== 1) || touches.current.size > 1) return
    dragged.current = false
    setMenu(null)
    const target = event.target as HTMLElement
    if (event.button === 0 && !target.closest('input')) {
      const seed = target.closest<HTMLElement>('.seed')
      const plotName = target.closest('.plot-name')
      const plot = plotName?.closest<HTMLElement>('.plot')
      if (seed) return startItemDrag(event, seed, seed.getAttribute('aria-label') ?? '')
      if (plot) return startItemDrag(event, plot, plotName!.textContent ?? '')
    }
    const start = camera
    const { clientX: x0, clientY: y0, pointerId } = event
    const move = (pointer: PointerEvent): void => {
      if (pointer.pointerId !== pointerId) return
      const dx = pointer.clientX - x0
      const dy = pointer.clientY - y0
      if (!dragged.current && Math.hypot(dx, dy) < DRAG_THRESHOLD) return
      dragged.current = true
      setLabel(null)
      setCamera({ ...start, x: start.x + dx, y: start.y + dy })
    }
    const end = (pointer?: PointerEvent): void => {
      if (pointer && pointer.pointerId !== pointerId) return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      cancelPress.current = null
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    cancelPress.current = () => end()
  }

  // Two fingers pinch to zoom and drag to pan. A second finger takes over from
  // whatever the first started.
  const pinchOf = (): { distance: number; mid: Point } => fingersApart(touches.current)

  const trackTouch = (event: React.PointerEvent): void => {
    if (event.pointerType !== 'touch') return
    const rect = viewport.current!.getBoundingClientRect()
    touches.current.set(event.pointerId, {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top
    })
    if (touches.current.size === 2) {
      cancelPress.current?.()
      afterPinch.current = null
      dragged.current = true
      setLabel(null)
      pinch.current = { ...pinchOf(), camera: cameraNow.current }
    }
  }

  useEffect(() => {
    const move = (event: PointerEvent): void => {
      if (!touches.current.has(event.pointerId)) return
      const rect = viewport.current!.getBoundingClientRect()
      const at = { x: event.clientX - rect.left, y: event.clientY - rect.top }
      touches.current.set(event.pointerId, at)
      // One finger left after a pinch: it pans.
      const panning = afterPinch.current
      if (panning && panning.id === event.pointerId) {
        setCamera({
          ...panning.camera,
          x: panning.camera.x + at.x - panning.from.x,
          y: panning.camera.y + at.y - panning.from.y
        })
        return
      }
      const start = pinch.current
      if (!start || touches.current.size < 2) return
      const now = fingersApart(touches.current)
      focus.current = now.mid
      const zoom = clampCamera((start.camera.zoom * now.distance) / start.distance)
      const scale = zoom / start.camera.zoom
      setCamera({
        zoom,
        x: now.mid.x - (start.mid.x - start.camera.x) * scale,
        y: now.mid.y - (start.mid.y - start.camera.y) * scale
      })
    }
    const lift = (event: PointerEvent): void => {
      if (!touches.current.delete(event.pointerId)) return
      if (afterPinch.current?.id === event.pointerId) afterPinch.current = null
      if (touches.current.size === 1 && pinch.current) {
        // From a pinch to one finger: carry on panning with it, from where it is.
        const [[id, from]] = touches.current
        afterPinch.current = { id, from, camera: cameraNow.current }
      }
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

  // After every camera move: zoomed far enough into a plot, dive into it; zoomed far
  // enough out of this one, climb to its parent. Either way, hand the next view where
  // the shared content is on screen, so it can line itself up and nothing jumps.
  useEffect(() => {
    const area = viewport.current
    if (settling.current) {
      // The stale look, from before the new view's own camera was set.
      settling.current = false
      navigating.current = false
      return
    }
    if (navigating.current || !area) return
    const view = area.getBoundingClientRect()
    const point = focus.current ?? { x: view.width / 2, y: view.height / 2 }
    const panned = camera.zoom === lastZoom.current
    lastZoom.current = camera.zoom
    const plots = [...area.querySelectorAll('.garden > .bed > .plot')].filter(canEnter)
    const bed = area.querySelector('.garden > .bed')?.getBoundingClientRect()
    const onScreen = bed ? coverage(bed, view) : 1
    const overIt = !bed || contains(bed, view.left + view.width / 2, view.top + view.height / 2)
    if (!panned || !startCoverage.current) startCoverage.current = { onScreen, overIt }

    const dive = (plot: HTMLElement): void => {
      navigating.current = true
      // In the plot's own view, its contents are the garden's first row onwards.
      const contents = plot.querySelector(':scope > .bed > *')?.getBoundingClientRect()
      handOff(contents ? { selector: '.garden > .bed > *', rect: contents } : null)
      enteredEmpty = contents
        ? null
        : { path: plot.dataset.path!, rect: plot.getBoundingClientRect() }
      onDive(plot.dataset.path!)
    }
    const climb = (slide: boolean): void => {
      navigating.current = true
      slideNext.current = slide ? path : null
      // In the parent's view, this view's contents are inside this plot.
      const plot = `.plot[data-path="${CSS.escape(path)}"]`
      const contents = area.querySelector('.garden > .bed > *')?.getBoundingClientRect()
      if (contents) {
        handOff({ selector: `${plot} > .bed > *`, rect: contents })
      } else {
        // Empty: the plot where it was on the way in (or filling most of the screen,
        // if it wasn't come into by zooming), moved as the camera has moved since.
        const was =
          enteredEmpty?.path === path
            ? enteredEmpty.rect
            : new DOMRect(
                view.left + view.width * 0.05,
                view.top + view.height * 0.05,
                view.width * 0.9,
                view.height * 0.9
              )
        const { x, y, zoom } = camera
        handOff({
          selector: plot,
          rect: new DOMRect(
            view.left + x + (was.left - view.left) * zoom,
            view.top + y + (was.top - view.top) * zoom,
            was.width * zoom,
            was.height * zoom
          )
        })
      }
      onClimb()
    }

    // Zoomed out of a slide, it's over: the zoom's own fade has taken over.
    if (sliding.current && camera.zoom <= 0.8 * baseline.current) sliding.current = null
    const start = sliding.current?.start
    if (start && plots.length > 0 && camera.zoom >= 0.99 * baseline.current) {
      const { nearest, next } = nearness(
        plots.map((plot) => plot.getBoundingClientRect()),
        view
      )
      const arrived = plots[nearest]
      const enough = arrived.dataset.path === sliding.current!.from ? start.back : start.at
      if (next <= enough && arrived.dataset.path) return dive(arrived)
    }
    // Only on zooming: panning over a big plot while zoomed in doesn't go into it
    // (only sliding does).
    if (camera.zoom > baseline.current && !panned) {
      const x = view.left + point.x
      const y = view.top + point.y
      const aimed = plots.find((plot) => {
        const box = plot.getBoundingClientRect()
        const bigEnough = box.width >= DIVE_AT * view.width || box.height >= DIVE_AT * view.height
        return contains(box, x, y) && bigEnough
      })
      if (aimed?.dataset.path) return dive(aimed)
    } else if (
      path !== '' &&
      camera.zoom < baseline.current &&
      // An empty plot has nothing to shrink: any zooming out leaves it.
      (!bed || shrunkBelow(area, CLIMB_AT))
    ) {
      return climb(false)
    }
    // Panned off towards a neighbour: mostly off screen, or the middle of the screen
    // off it, onto where a neighbour would be. (Measured against how it was before
    // the pan, as a zoom aimed near the edge can leave it partly off screen already.)
    const begun = startCoverage.current
    const leaveAt = Math.min(SLIDE_CLIMB_AT, begun.onScreen - 0.15)
    const leaving = onScreen < leaveAt || (begun.overIt && !overIt)
    if (path !== '' && panned && leaving) climb(true)
  }, [camera, path, onDive, onClimb])

  // The fade that carries one view into the next: zooming into a plot, everything
  // round it (its neighbours, its own name and outline) fades away as it grows to fill the
  // screen, gone by the time it's dived into; zooming out, it all fades back. Set
  // by the camera, never on a timer, so it can't hold the zoom up or lag behind it.
  useLayoutEffect(() => {
    const area = viewport.current
    // Not on a new view's first render, still drawn with the last view's camera.
    if (!area || camera !== cameraNow.current) return
    const view = area.getBoundingClientRect()
    const point = focus.current ?? { x: view.width / 2, y: view.height / 2 }
    const items = [...area.querySelectorAll<HTMLElement>('.garden > .bed > *')]
    let aimed: HTMLElement | null = null
    let fill = 0
    const boxes = items.map((item) => item.getBoundingClientRect())
    // (Zooming at the greenhouse's plot fades nothing, as there's no going into it.)
    for (const [i, item] of items.entries()) {
      if (!canEnter(item)) continue
      if (!contains(boxes[i], view.left + point.x, view.top + point.y)) continue
      aimed = item
      fill = Math.max(boxes[i].width / view.width, boxes[i].height / view.height)
    }
    let faded = 0
    if (aimed) {
      // A plot that fills much of the screen already, before any zooming, starts
      // its fade from there, so nothing's faded at rest.
      const rest = fill / camera.zoom
      const from = Math.min(FADE_TO - 0.1, Math.max(FADE_FROM, rest + 0.1))
      faded = smooth((fill - from) / (FADE_TO - from))
    }
    // Sliding sideways (see SLIDE_*), until zooming out a fifth of the way hands
    // over to the zoom's own fade. The plot nearest the middle shows whole, with no
    // outline, as in its own view; the others show as they come near, and with them
    // its outline, and everything else (the greenhouse among it).
    const slide = sliding.current ? smooth((camera.zoom / baseline.current - 0.8) / 0.2) : 0
    const plots = items.filter(canEnter)
    const slid = new Map<HTMLElement, { opacity: number; shell: number }>()
    let between = 0
    if (sliding.current && slide > 0 && plots.length > 0) {
      const { nearest, near, next } = nearness(
        plots.map((plot) => boxes[items.indexOf(plot)]),
        view
      )
      sliding.current.start ??= { at: Math.max(SLIDE_AT, next + 0.05), back: next - 0.1 }
      const { at } = sliding.current.start
      const showing = (n: number): number => smooth((n - at) / (1 - at))
      between = showing(next)
      plots.forEach((plot, i) =>
        slid.set(
          plot,
          i === nearest ? { opacity: 1, shell: between } : { opacity: showing(near[i]), shell: 1 }
        )
      )
    }
    items.forEach((item) => {
      let opacity = item === aimed ? 1 : 1 - faded
      // Its outline (and name) fade without its contents (see .plot.dissolving).
      let shell = item === aimed ? 1 - faded : 1
      if (slide > 0) {
        const to = slid.get(item) ?? { opacity: between, shell: 1 }
        opacity += (to.opacity - opacity) * slide
        shell += (to.shell - shell) * slide
      }
      item.style.opacity = opacity > 0.999 ? '' : String(opacity)
      const fading = item.classList.contains('plot') && shell < 0.999
      const name = item.querySelector<HTMLElement>(':scope > .plot-name')
      if (name) name.style.opacity = fading ? String(shell) : ''
      item.classList.toggle('dissolving', fading)
      if (fading) item.style.setProperty('--plot-shell', String(shell))
      else item.style.removeProperty('--plot-shell')
    })
  }, [camera, nodes, path])

  // The Fit control shows whenever the view isn't the plain fitted garden.
  const moved = Math.abs(camera.zoom - 1) > 0.01 || Math.abs(camera.x) > 1 || Math.abs(camera.y) > 1

  // One handler for every seed: show its name on hover or keyboard focus.
  const showLabel = (event: React.SyntheticEvent): void => {
    const seed = (event.target as Element).closest<HTMLElement>('.seed')
    if (!seed) return
    const rect = seed.getBoundingClientRect()
    setLabel({
      name: seed.getAttribute('aria-label') ?? '',
      x: rect.left + rect.width / 2,
      y: rect.top
    })
  }
  const hideLabel = (): void => setLabel(null)

  const startRename = (itemPath: string, kind: 'seed' | 'plot', x = 0, y = 0): void => {
    setMenu(null)
    setLabel(null)
    setRenaming({ path: itemPath, kind, x, y })
  }

  // Saves a new name, unless it's empty or unchanged.
  const finishRename = (itemPath: string, value: string, before: string): void => {
    setRenaming(null)
    if (value.trim() && value.trim() !== before) attempt(onRename(itemPath, value.trim()))
  }

  // Right-click a seed or plot for its menu.
  const openMenu = (event: React.MouseEvent): void => {
    const item = (event.target as HTMLElement).closest<HTMLElement>('.seed, .plot')
    if (!item?.dataset.path) return
    event.preventDefault()
    setLabel(null)
    setMenu({
      path: item.dataset.path,
      kind: item.classList.contains('plot') ? 'plot' : 'seed',
      x: event.clientX,
      y: event.clientY
    })
  }

  // The menu closes on a click anywhere else, or Escape.
  useEffect(() => {
    if (!menu) return
    const close = (): void => setMenu(null)
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [menu])

  const renamingSeed = renaming?.kind === 'seed' ? renaming : null
  const menuName = menu ? seedName(menu.path.split('/').pop() ?? '') : ''

  return (
    <>
      <div
        ref={viewport}
        className="garden-view"
        onPointerDownCapture={trackTouch}
        onPointerDown={startPan}
        onContextMenu={openMenu}
        onClickCapture={(event) => {
          // The click that ends a pan shouldn't open whatever it ended on.
          if (!dragged.current) return
          event.stopPropagation()
          event.preventDefault()
          dragged.current = false
        }}
      >
        <CobblePattern />
        <div
          ref={lens}
          className="garden-lens"
          style={{
            transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`
          }}
        >
          {nodes.length === 0 ? (
            <p className="hint">Nothing planted here yet.</p>
          ) : (
            <div
              className="garden"
              ref={ref}
              onPointerOver={showLabel}
              onPointerOut={hideLabel}
              onFocus={showLabel}
              onBlur={hideLabel}
            >
              <Bed
                folder={path}
                nodes={nodes}
                paths={paths}
                onOpen={onOpen}
                onOpenPlot={onOpenPlot}
                renaming={renaming?.kind === 'plot' ? renaming.path : null}
                onFinishRename={finishRename}
              />
            </div>
          )}
        </div>
        {moved && (
          <div
            className="board-toolbar garden-toolbar"
            onPointerDown={(event) => event.stopPropagation()}
          >
            <span className="board-zoom">{Math.round(camera.zoom * 100)}%</span>
            <button
              className="nav-button wide"
              onClick={() => setCamera(IDENTITY)}
              title="Fit the garden to the screen"
            >
              Fit
            </button>
          </div>
        )}
      </div>
      {/* Outside the zoomed garden, so these are the same readable size at any zoom. */}
      {label && !dragging && (
        <div className="seed-label" role="tooltip" style={{ left: label.x, top: label.y }}>
          {label.name}
        </div>
      )}
      {dragging && (
        <div className="drag-ghost" style={{ left: dragging.x, top: dragging.y }}>
          {dragging.name}
        </div>
      )}
      {renamingSeed && (
        <input
          className="seed-rename"
          style={{ left: renamingSeed.x, top: renamingSeed.y }}
          defaultValue={seedName(renamingSeed.path.split('/').pop() ?? '')}
          aria-label="New name"
          autoFocus
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={(event) => {
            // Escape puts the old name back, so finishing changes nothing.
            if (event.key === 'Escape') {
              event.currentTarget.value = seedName(renamingSeed.path.split('/').pop() ?? '')
            }
            if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur()
          }}
          onBlur={(event) =>
            finishRename(
              renamingSeed.path,
              event.currentTarget.value,
              seedName(renamingSeed.path.split('/').pop() ?? '')
            )
          }
        />
      )}
      {menu && (
        <ul
          className="item-menu"
          role="menu"
          style={{ left: menu.x, top: menu.y }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <li className="item-menu-title">{menuName || 'garden'}</li>
          <li>
            <button
              role="menuitem"
              onClick={() => {
                setMenu(null)
                if (menu.kind === 'plot') onOpenPlot(menu.path)
                else onOpen(menu.path)
              }}
            >
              Open
            </button>
          </li>
          <li>
            <button
              role="menuitem"
              onClick={() => startRename(menu.path, menu.kind, menu.x, menu.y)}
            >
              Rename
            </button>
          </li>
          <li>
            <button
              role="menuitem"
              className="danger"
              onClick={() => {
                setMenu(null)
                // A plot with anything in it asks first.
                const node = menu.kind === 'plot' ? findNode(nodes, menu.path) : null
                const inside = node ? countInside(node) : { plants: 0, plots: 0 }
                if (node && inside.plants + inside.plots > 0) {
                  setConfirming({ path: menu.path, name: node.name, ...inside })
                } else {
                  attempt(onTrash(menu.path))
                }
              }}
            >
              Move to Recycle Bin
            </button>
          </li>
        </ul>
      )}
      {problem && (
        <div className="garden-problem" role="alert">
          {problem}
        </div>
      )}
      {confirming && (
        <ConfirmTrash
          confirming={confirming}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            setConfirming(null)
            attempt(onTrash(confirming.path))
          }}
        />
      )}
    </>
  )
}

interface ConfirmTrashProps {
  confirming: Confirming
  onCancel: () => void
  onConfirm: () => void
}

// "Are you sure?" for a plot that still has things in it.
function ConfirmTrash({ confirming, onCancel, onConfirm }: ConfirmTrashProps): React.JSX.Element {
  const { name, plants, plots } = confirming
  const contents = [plants && plural(plants, 'note'), plots && plural(plots, 'folder')]
    .filter(Boolean)
    .join(' and ')
  return (
    <ConfirmDialog
      title={`Move “${name}” to the Recycle Bin?`}
      message={`There ${plants + plots === 1 ? 'is' : 'are'} ${contents} in it. You can restore it from the Recycle Bin later.`}
      confirm="Move to Recycle Bin"
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  )
}

interface BedProps {
  // The folder whose contents these are.
  folder: string
  nodes: TreeNode[]
  // The stone paths between plots (layPaths), by folder.
  paths: ReturnType<typeof layPaths>
  onOpen: (path: string) => void
  onOpenPlot: (path: string) => void
  // The plot whose name is being edited (from the right-click menu), if any.
  renaming: string | null
  onFinishRename: (path: string, value: string, before: string) => void
}

// What grows in one folder: its seeds as one group, then its sub-plots.
// packBeds sets its width.
function Bed(props: BedProps): React.JSX.Element {
  const { folder: here, nodes, paths, onOpen, onOpenPlot, renaming, onFinishRename } = props
  const folders = nodes.filter((node) => node.kind === 'folder')
  const notes = nodes.filter((node) => node.kind !== 'folder')
  const drawn = paths.get(here)

  return (
    <div className="bed" data-bed={here}>
      {notes.length > 0 && <Seeds notes={notes} onOpen={onOpen} />}
      {folders.map((folder) => (
        <section
          key={folder.path}
          // The greenhouse, where habits grow, is drawn as glass.
          className={folder.path === GREENHOUSE ? 'plot greenhouse-plot' : 'plot'}
          data-path={folder.path}
          onClick={(event) => {
            // Only the innermost plot under the click should open.
            event.stopPropagation()
            onOpenPlot(folder.path)
          }}
        >
          {renaming === folder.path ? (
            <input
              className="plot-name editing"
              defaultValue={folder.name}
              aria-label="New folder name"
              autoFocus
              onFocus={(event) => event.currentTarget.select()}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                // Escape puts the old name back, so finishing changes nothing.
                if (event.key === 'Escape') event.currentTarget.value = folder.name
                if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur()
              }}
              onBlur={(event) =>
                onFinishRename(folder.path, event.currentTarget.value, folder.name)
              }
            />
          ) : (
            // Renaming is in the right-click menu; a click here opens the plot.
            <span className="plot-name">
              <span>{folder.name}</span>
            </span>
          )}
          <Bed {...props} folder={folder.path} nodes={folder.children ?? []} />
        </section>
      ))}
      {drawn && <BedPaths drawn={drawn} />}
    </div>
  )
}

// A bed's paths (paved as the theme says: --path-paving): behind its plots,
// reaching out into the room round it (the plot's padding, or the garden's), and
// never in the way of a click. Every strip is edged, then paved over: the edging is
// a little bigger, so it only shows round the outside of the paving, never across
// the joins between strips. Stepping stones on top, if the theme lays them, and a
// line down the middle, if it draws one (--path-lane). The corners' rounding is the
// theme's too (--path-radius, --path-edge-radius).
function BedPaths({ drawn }: { drawn: BedPathsLaid }): React.JSX.Element {
  const width = drawn.size.width + drawn.pad.left + drawn.pad.right
  const height = drawn.size.height + drawn.pad.bottom
  const EDGE = 1
  return (
    <svg
      className="bed-paths"
      aria-hidden="true"
      style={{ left: -drawn.pad.left, width, height }}
      viewBox={`${-drawn.pad.left} 0 ${width} ${height}`}
    >
      {drawn.strips.map((strip, i) => (
        <rect
          key={`edge${i}`}
          className="path-edge"
          x={strip.x - EDGE}
          y={strip.y - EDGE}
          width={strip.width + EDGE * 2}
          height={strip.height + EDGE * 2}
        />
      ))}
      {drawn.strips.map((strip, i) => (
        <rect key={i} className="path-cobbles" {...strip} />
      ))}
      <g className="path-steps">
        {drawn.steps.map((step, i) => (
          <g key={i} transform={`translate(${step.x.toFixed(2)} ${step.y.toFixed(2)})`}>
            <ellipse
              className="path-step"
              rx={step.rx}
              ry={step.ry}
              transform={`rotate(${step.angle.toFixed(1)})`}
            />
            {/* Lit from above: a lighter top, a little higher than the stone. */}
            <ellipse
              className="path-step-light"
              rx={step.rx * 0.78}
              ry={step.ry * 0.62}
              transform={`translate(0 ${(-step.ry * 0.2).toFixed(2)}) rotate(${step.angle.toFixed(1)})`}
            />
          </g>
        ))}
      </g>
      <path className="path-lane" d={drawn.lane} />
    </svg>
  )
}

// The paving tiles a theme can fill paths with (paths.ts): cobbles and gravel.
// Defined once for the whole view; each bed's paths line up on them from their own
// top-left corner, which is the same inside a plot and in that plot's own view.
function CobblePattern(): React.JSX.Element {
  return (
    <svg className="cobble-pattern" aria-hidden="true" width="0" height="0">
      <defs>
        <pattern
          id="garden-gravel"
          patternUnits="userSpaceOnUse"
          width={GRAVEL_TILE}
          height={GRAVEL_TILE}
        >
          <rect className="gravel" width={GRAVEL_TILE} height={GRAVEL_TILE} />
          <path className="gravel-light" d={GRAVEL.light} />
          <path className="gravel-dark" d={GRAVEL.dark} />
        </pattern>
        <pattern
          id="garden-cobbles"
          patternUnits="userSpaceOnUse"
          width={COBBLE_TILE}
          height={COBBLE_TILE}
        >
          <rect className="cobble-joints" width={COBBLE_TILE} height={COBBLE_TILE} />
          <path className="cobble-stone" d={COBBLES.stones} />
          <path className="cobble-light" d={COBBLES.light} />
        </pattern>
      </defs>
    </svg>
  )
}

interface SeedsProps {
  notes: TreeNode[]
  onOpen: (path: string) => void
}

function Seeds({ notes, onOpen }: SeedsProps): React.JSX.Element {
  // A roughly square grid, so a plot's area grows with the number of notes in it.
  // Each column and row is as big as its biggest tree (see .seeds).
  const columns = Math.ceil(Math.sqrt(notes.length))

  return (
    <div className="seeds" style={{ '--seed-columns': columns } as CSSProperties}>
      {notes.map((note) => {
        const name = seedName(note.name)
        return (
          <button
            key={note.path}
            // Boards and handwritten notes get their own look, so they stand out
            // from notes.
            className={
              note.kind === 'board'
                ? 'seed board-seed'
                : note.kind === 'ink'
                  ? 'seed ink-seed'
                  : 'seed'
            }
            data-path={note.path}
            data-variant={seedVariant(note.path)}
            data-growth={growth(note.kind, note.size)}
            aria-label={name}
            onClick={(event) => {
              event.stopPropagation()
              onOpen(note.path)
            }}
          />
        )
      })}
    </div>
  )
}

export default GardenView
