import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import type { TreeNode } from '../../../shared/types'
import { IDENTITY, zoomAround, type Camera } from '../camera'
import { handOff, takeHandoff } from '../zoom'
import { seedName } from '../files'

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
  // natural width instead.
  for (const label of garden.querySelectorAll<HTMLElement>('.plot-name')) {
    const text = label.firstElementChild?.getBoundingClientRect().width ?? 0
    label.style.minWidth = `${Math.ceil(text)}px`
  }

  const beds = [...garden.querySelectorAll<HTMLElement>('.bed')]
  for (const bed of beds) bed.style.removeProperty('width')

  // Innermost first, so each plot already has its final size when its parent is packed.
  for (const bed of beds.reverse()) {
    const gap = parseFloat(getComputedStyle(bed).columnGap) || 0
    const items = [...bed.children].map((child) => child.getBoundingClientRect())
    if (items.length === 0) continue
    // Half a gap of slack soaks up border rounding at other zooms, but is too
    // small to let another item onto a row.
    bed.style.width = `${Math.ceil(bestWidth(items, gap) + gap / 2)}px`
  }
}

interface GardenViewProps {
  nodes: TreeNode[]
  // The plot being shown. '' is the whole garden.
  path: string
  onOpen: (path: string) => void
  onOpenPlot: (path: string) => void
  // The free camera zoomed far into a plot, or far back out of this one.
  onDive: (path: string) => void
  onClimb: () => void
}

// Zooming in until a plot covers this much of the screen's width or height dives into it.
const DIVE_AT = 0.9
// Zooming out to this fraction of the view's starting zoom climbs to the parent.
const CLIMB_AT = 0.6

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

// The home screen: every folder is a plot, every note a seed inside it. The garden
// is fitted to the screen, and a free camera (pan and zoom) sits on top of that.
function GardenView({
  nodes,
  path,
  onOpen,
  onOpenPlot,
  onDive,
  onClimb
}: GardenViewProps): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  // Carries the camera's transform, between the viewport and the fitted garden.
  const lens = useRef<HTMLDivElement>(null)
  const [camera, setCamera] = useState<Camera>(IDENTITY)
  // The seed whose name is showing, and the point just above it.
  const [label, setLabel] = useState<{ name: string; x: number; y: number } | null>(null)
  // Set once a press has moved far enough to be a pan, so its click is swallowed.
  const dragged = useRef(false)
  // Fingers on the garden, in viewport pixels, and the pinch they started (if two).
  const touches = useRef(new Map<number, Point>())
  const pinch = useRef<{ distance: number; mid: Point; camera: Camera } | null>(null)
  const cancelPan = useRef<(() => void) | null>(null)
  // Where the zoom is aimed (the cursor, or the middle of a pinch), in viewport
  // pixels; null means the middle of the view.
  const focus = useRef<Point | null>(null)
  // The zoom this view started at. Diving needs more than this, climbing much less,
  // so arriving in a view never sets off another dive or climb straight away.
  const baseline = useRef(1)
  // A dive or climb is under way: don't start another.
  const navigating = useRef(false)
  // The camera a new view has just been given. Until it has actually been applied,
  // the camera still holds the previous view's zoom, which would look like a dive.
  const settling = useRef<Camera | null>(null)

  // Scale the garden to fill the area: a few plots get big, a crowded garden shrinks
  // to fit. CSS zoom re-lays it out, so it stays crisp. Done without the camera's
  // transform, which would otherwise throw the measurements off.
  useLayoutEffect(() => {
    const garden = ref.current
    const area = viewport.current
    const layer = lens.current
    if (!garden || !area || !layer) return

    const unmoved = (measure: () => void): void => {
      const transform = layer.style.transform
      layer.style.transform = 'none'
      measure()
      layer.style.transform = transform
    }

    const fitsAt = (zoom: number): boolean => {
      garden.style.setProperty('zoom', String(zoom))
      return area.scrollHeight <= area.clientHeight && area.scrollWidth <= area.clientWidth
    }

    const fit = (): void => {
      if (fitsAt(MAX_ZOOM)) return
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
      garden.style.setProperty('zoom', '1')
      packBeds(garden)
      fit()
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
    settling.current = start
    setCamera(start)
    baseline.current = start.zoom
    focus.current = null
    // Re-fit on the next frame: doing it inside the observer callback makes it complain.
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => unmoved(fit))
    })
    observer.observe(area)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [nodes])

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
              clampCamera(current.zoom * Math.exp(-event.deltaY * 0.002)),
              event.clientX - rect.left,
              event.clientY - rect.top
            )
          : { ...current, x: current.x - event.deltaX, y: current.y - event.deltaY }
      )
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [])

  // Drag anywhere to pan. A press that doesn't move is still a click on a seed or plot.
  const startPan = (event: React.PointerEvent): void => {
    if ((event.button !== 0 && event.button !== 1) || touches.current.size > 1) return
    dragged.current = false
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
      cancelPan.current = null
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    cancelPan.current = () => end()
  }

  // Two fingers pinch to zoom and drag to pan.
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
      cancelPan.current?.()
      dragged.current = true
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

  // After every camera move: zoomed far enough into a plot, dive into it; zoomed far
  // enough out of this one, climb to its parent. Either way, hand the next view where
  // the shared content is on screen, so it can line itself up and nothing jumps.
  useEffect(() => {
    const area = viewport.current
    if (settling.current) {
      // Ignore everything until the new view's own camera is in place.
      if (camera !== settling.current) return
      settling.current = null
      navigating.current = false
      return
    }
    if (navigating.current || !area) return
    const view = area.getBoundingClientRect()
    const point = focus.current ?? { x: view.width / 2, y: view.height / 2 }

    if (camera.zoom > baseline.current) {
      for (const plot of area.querySelectorAll<HTMLElement>('.garden > .bed > .plot')) {
        const box = plot.getBoundingClientRect()
        const x = view.left + point.x
        const y = view.top + point.y
        const aimedAt = x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
        const bigEnough = box.width >= DIVE_AT * view.width || box.height >= DIVE_AT * view.height
        if (!aimedAt || !bigEnough || !plot.dataset.path) continue
        navigating.current = true
        // In the plot's own view, its contents are the garden's first row onwards.
        const contents = plot.querySelector(':scope > .bed > *')?.getBoundingClientRect()
        handOff(contents ? { selector: '.garden > .bed > *', rect: contents } : null)
        onDive(plot.dataset.path)
        return
      }
    } else if (path !== '' && camera.zoom < baseline.current * CLIMB_AT) {
      navigating.current = true
      // In the parent's view, this view's contents are inside this plot.
      const contents = area.querySelector('.garden > .bed > *')?.getBoundingClientRect()
      handOff(
        contents
          ? { selector: `.plot[data-path="${CSS.escape(path)}"] > .bed > *`, rect: contents }
          : null
      )
      onClimb()
    }
  }, [camera, path, onDive, onClimb])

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

  return (
    <>
      <div
        ref={viewport}
        className="garden-view"
        onPointerDownCapture={trackTouch}
        onPointerDown={startPan}
        onClickCapture={(event) => {
          // The click that ends a pan shouldn't open whatever it ended on.
          if (!dragged.current) return
          event.stopPropagation()
          event.preventDefault()
          dragged.current = false
        }}
      >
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
              <Bed nodes={nodes} onOpen={onOpen} onOpenPlot={onOpenPlot} />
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
      {/* Outside the zoomed garden, so it's the same readable size at any zoom. */}
      {label && (
        <div className="seed-label" role="tooltip" style={{ left: label.x, top: label.y }}>
          {label.name}
        </div>
      )}
    </>
  )
}

interface BedProps {
  nodes: TreeNode[]
  onOpen: (path: string) => void
  onOpenPlot: (path: string) => void
}

// What grows in one folder: its seeds as one group, then its sub-plots.
// packBeds sets its width.
function Bed({ nodes, onOpen, onOpenPlot }: BedProps): React.JSX.Element {
  const folders = nodes.filter((node) => node.kind === 'folder')
  const notes = nodes.filter((node) => node.kind !== 'folder')

  return (
    <div className="bed">
      {notes.length > 0 && <Seeds notes={notes} onOpen={onOpen} />}
      {folders.map((folder) => (
        <section
          key={folder.path}
          className="plot"
          data-path={folder.path}
          onClick={(event) => {
            // Only the innermost plot under the click should open.
            event.stopPropagation()
            onOpenPlot(folder.path)
          }}
        >
          {/* A real button for keyboard users; its click bubbles up to the plot. */}
          <button className="plot-name">
            <span>{folder.name}</span>
          </button>
          <Bed nodes={folder.children ?? []} onOpen={onOpen} onOpenPlot={onOpenPlot} />
        </section>
      ))}
    </div>
  )
}

// One of four kinds for a seed, fixed by its path, so a theme can draw seeds
// differently (Arborist's pines, oaks, birches and shrubs) and each keeps its look.
function variantOf(path: string): number {
  let hash = 0
  for (let i = 0; i < path.length; i++) hash = (hash * 31 + path.charCodeAt(i)) | 0
  return Math.abs(hash) % 4
}

interface SeedsProps {
  notes: TreeNode[]
  onOpen: (path: string) => void
}

function Seeds({ notes, onOpen }: SeedsProps): React.JSX.Element {
  // A roughly square grid, so a plot's area grows with the number of notes in it.
  const columns = Math.ceil(Math.sqrt(notes.length))

  return (
    <div className="seeds" style={{ '--seed-columns': columns } as CSSProperties}>
      {notes.map((note) => {
        const name = seedName(note.name)
        return (
          <button
            key={note.path}
            // Boards get their own marker, so they stand out from notes.
            className={note.kind === 'board' ? 'seed board-seed' : 'seed'}
            data-path={note.path}
            data-variant={variantOf(note.path)}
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
