import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import type { TreeNode } from '../../../shared/types'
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
  onOpen: (path: string) => void
  onOpenPlot: (path: string) => void
}

// The home screen: every folder is a plot, every note a seed inside it.
function GardenView({ nodes, onOpen, onOpenPlot }: GardenViewProps): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  // The seed whose name is showing, and the point just above it.
  const [label, setLabel] = useState<{ name: string; x: number; y: number } | null>(null)

  // Scale the garden to fill the area: a few plots get big, a crowded garden shrinks
  // to fit. CSS zoom re-lays it out, so it stays crisp.
  useLayoutEffect(() => {
    const garden = ref.current
    const area = garden?.parentElement
    if (!garden || !area) return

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
    garden.style.setProperty('zoom', '1')
    packBeds(garden)
    fit()
    // Re-fit on the next frame: fitting can add or remove a scrollbar, which resizes
    // the area again, and doing that inside the observer callback makes it complain.
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fit)
    })
    observer.observe(area)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [nodes])

  if (nodes.length === 0) {
    return <p className="hint">Nothing planted here yet.</p>
  }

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
        className="garden"
        ref={ref}
        onPointerOver={showLabel}
        onPointerOut={hideLabel}
        onFocus={showLabel}
        onBlur={hideLabel}
      >
        <Bed nodes={nodes} onOpen={onOpen} onOpenPlot={onOpenPlot} />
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

// What grows in one folder: its seeds as one group, then its sub-plots.
// packBeds sets its width.
function Bed({ nodes, onOpen, onOpenPlot }: GardenViewProps): React.JSX.Element {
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
