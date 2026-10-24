// Cobbled paths through the garden view (GardenView): walks along the gaps between
// rows of plots and inside each plot's fence, and a path up to every plot's gate.
// Paths never move anything: they're worked out from where the layout has already
// put things, and drawn behind it.

export interface Item {
  // Where it is in its bed, in CSS pixels.
  x: number
  y: number
  width: number
  height: number
  // A plot (it has a gate to reach); otherwise a group of seeds.
  plot: boolean
}

// One bed (a folder's contents) as laid out, and the room around it inside its plot.
export interface BedLayout {
  width: number
  height: number
  items: Item[]
  // The space between items.
  gap: number
  // The room between the bed and its plot's fence (or the garden's edge).
  pad: { left: number; right: number; bottom: number }
}

// A stretch of path: a straight line, across or down, along its middle.
export interface Segment {
  x1: number
  y1: number
  x2: number
  y2: number
}

// The paths a bed needs, as lines: a walk along its bottom and along each gap
// between its rows, joined up its sides (when there's more than one row), and a
// path from each plot's gate (bottom middle) to the walk below it. None for a bed
// of seeds alone.
export function pathSegments({ width, height, items, gap, pad }: BedLayout): Segment[] {
  if (!items.some((item) => item.plot)) return []
  const left = -pad.left / 2
  const right = width + pad.right / 2
  const bottom = height + pad.bottom / 2
  const segments: Segment[] = []

  // Rows: items sharing a top (the layout lines each row up along its top).
  const rows: Item[][] = []
  for (const item of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.at(-1)
    if (row && Math.abs(row[0].y - item.y) < 1) row.push(item)
    else rows.push([item])
  }
  const rowBottom = (row: Item[]): number => Math.max(...row.map((item) => item.y + item.height))
  // Where the path below each row is: the middle of the gap after it, or (for the
  // last row) the bed's bottom edge, where the path round the edge picks up.
  // Everything inside the bed stops at its edges, so none of it depends on the room
  // round the edge, which differs between a plot drawn in its parent and in its own view.
  const below = rows.map((row, r) => (r < rows.length - 1 ? rowBottom(row) + gap / 2 : height))

  rows.forEach((row, r) => {
    if (r < rows.length - 1) {
      segments.push({ x1: 0, y1: below[r], x2: width, y2: below[r] })
    }
    // From each plot's gate down to the walk below its row (unless it's right on it).
    for (const item of row) {
      const gate = item.y + item.height
      if (!item.plot || below[r] - gate < 1) continue
      const x = item.x + item.width / 2
      segments.push({ x1: x, y1: gate, x2: x, y2: below[r] })
    }
  })
  // The bottom walk, and the sides joining the walks between rows down to it, last:
  // inside its parent a plot has less room round its edge than in its own view, so
  // only these differ between the two.
  if (rows.length > 1) {
    segments.push(
      { x1: left, y1: below[0], x2: left, y2: bottom },
      { x1: right, y1: below[0], x2: right, y2: bottom }
    )
    // Each walk between rows carried on out to the sides.
    for (const y of below.slice(0, -1)) {
      segments.push({ x1: left, y1: y, x2: 0, y2: y }, { x1: width, y1: y, x2: right, y2: y })
    }
  }
  // The bottom row's gate paths carried on from the bed's edge down to the walk.
  for (const item of rows.at(-1) ?? []) {
    if (!item.plot) continue
    const x = item.x + item.width / 2
    segments.push({ x1: x, y1: height, x2: x, y2: bottom })
  }
  segments.push({ x1: left, y1: bottom, x2: right, y2: bottom })
  return segments
}

// How wide every path is: one width throughout, so paths meet in clean corners.
// Narrow enough to fit inside a plot's fence with soil showing either side; set by
// the gap between plots, so it's the same inside a plot and in its own view.
export const pathWidth = (gap: number): number => Math.round(gap * 0.42)

// A repeatable random sequence (mulberry32), so a garden's stones stay put.
function randomFrom(seed: string): () => number {
  let state = 0
  for (let i = 0; i < seed.length; i++) state = (Math.imul(state, 31) + seed.charCodeAt(i)) | 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const fmt = (n: number): string => n.toFixed(2)

// The paving: small cobbles in staggered rows, as a tile that repeats seamlessly in
// both directions. Two tones of stone, with the joints showing between them.
export const COBBLE_TILE = 48
const COBBLE_ROW = 6

function cobbleTile(): { stones: string; light: string } {
  const random = randomFrom('cobbles')
  let stones = ''
  let light = ''
  for (let row = 0; row < COBBLE_TILE / COBBLE_ROW; row++) {
    const y = row * COBBLE_ROW
    // Stones of 4 to 7 across, the row filling the tile exactly so it wraps; each
    // row starts somewhere different, so the joints don't line up.
    const widths: number[] = []
    let left = COBBLE_TILE
    while (left > 0) {
      const width = left < 8 ? left : 4 + Math.round(random() * 3)
      widths.push(width)
      left -= width
    }
    let x = random() * COBBLE_TILE
    for (const width of widths) {
      const inset = 0.55
      // A slightly lopsided rounded stone in its cell.
      const jitter = (): number => (random() - 0.5) * 0.7
      const shape = (dx: number): string => {
        const x0 = x + dx + inset + jitter()
        const x1 = x + dx + width - inset + jitter()
        const y0 = y + inset + jitter() * 0.6
        const y1 = y + COBBLE_ROW - inset + jitter() * 0.6
        const r = 1.4
        return (
          `M${fmt(x0 + r)} ${fmt(y0)}H${fmt(x1 - r)}Q${fmt(x1)} ${fmt(y0)} ${fmt(x1)} ${fmt(y0 + r)}` +
          `V${fmt(y1 - r)}Q${fmt(x1)} ${fmt(y1)} ${fmt(x1 - r)} ${fmt(y1)}H${fmt(x0 + r)}` +
          `Q${fmt(x0)} ${fmt(y1)} ${fmt(x0)} ${fmt(y1 - r)}V${fmt(y0 + r)}Q${fmt(x0)} ${fmt(y0)} ${fmt(x0 + r)} ${fmt(y0)}Z`
        )
      }
      // A stone running off the right edge comes back on the left.
      const drawn = shape(0) + (x + width > COBBLE_TILE ? shape(-COBBLE_TILE) : '')
      if (random() < 0.35) light += drawn
      else stones += drawn
      x += width
    }
  }
  return { stones, light }
}

export const COBBLES = cobbleTile()

// A strip of paving.
export interface Strip {
  x: number
  y: number
  width: number
  height: number
}

// The paved strips for `segments`, `across` wide (pathWidth). Each runs half its
// width past both ends, so strips that meet overlap into a square corner, and
// their cobbles (one grid for the whole bed) carry straight on through the join.
export function pathStrips(segments: Segment[], across: number): Strip[] {
  const half = across / 2
  return segments.map(({ x1, y1, x2, y2 }) => {
    return x1 === x2
      ? {
          x: x1 - half,
          y: Math.min(y1, y2) - half,
          width: across,
          height: Math.abs(y2 - y1) + across
        }
      : {
          x: Math.min(x1, x2) - half,
          y: y1 - half,
          width: Math.abs(x2 - x1) + across,
          height: across
        }
  })
}
