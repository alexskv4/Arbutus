// Cobbled paths through the garden view (GardenView): from each plot's entrance (its
// own gate, or the garden's entrance at the bottom) to the gate of every plot inside
// it, along the gaps between plots, keeping the walking short. Paths never move
// anything: they're worked out from where the layout has already put things, and
// drawn behind it.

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
  // Across, where the way in is: the plot's gate (the middle of its bottom fence).
  // None for the whole garden, whose paths only join its plots to each other.
  entrance?: number
}

// A stretch of path: a straight line, across or down, along its middle.
export interface Segment {
  x1: number
  y1: number
  x2: number
  y2: number
}

// How far `x` lies outside the span of `xs` (0 inside it, or if there's no span).
function beyond(xs: number[], x: number): number {
  if (xs.length === 0) return 0
  return Math.max(0, Math.min(...xs) - x, x - Math.max(...xs))
}

// The paths a bed needs, as lines. Below each row of plots runs a walk (in the gap
// to the next row; for the last row, in the room above the fence), reaching only as
// far as it has to: to each gate path coming down from the row above it, and to
// where it crosses down to the next walk. That crossing goes through whichever gap
// in the row between (or the space past its end, or the margin) adds the least
// walking. The last walk leads out through the entrance, if there is one. No loops,
// nothing leading nowhere. None for a bed of seeds alone, or for a garden with only
// one plot (there's nothing to join it to).
export function pathSegments({ width, height, items, gap, pad, entrance }: BedLayout): Segment[] {
  const plots = items.filter((item) => item.plot).length
  if (plots === 0 || (entrance === undefined && plots === 1)) return []
  const segments: Segment[] = []

  // Rows: items sharing a top (the layout lines each row up along its top).
  const rows: Item[][] = []
  for (const item of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.at(-1)
    if (row && Math.abs(row[0].y - item.y) < 1) row.push(item)
    else rows.push([item])
  }
  const last = rows.length - 1
  const rowBottom = (row: Item[]): number => Math.max(...row.map((item) => item.y + item.height))
  // Where each row's walk runs: the middle of the gap below it, or for the last row,
  // halfway down the room between the bed and its fence.
  const walkAt = rows.map((row, r) =>
    r < last ? rowBottom(row) + gap / 2 : height + pad.bottom / 2
  )
  const middle = (item: Item): number => item.x + item.width / 2
  const gates = rows.map((row) => row.filter((item) => item.plot).map(middle))

  // Ways down through row `r`, between its walk above and the one below: the gaps
  // between its items, the space past its last item, and the margins either side.
  const waysThrough = (row: Item[]): number[] => {
    const ways = [-pad.left / 2, width + pad.right / 2]
    for (let i = 1; i < row.length; i++) ways.push((row[i - 1].x + row[i - 1].width + row[i].x) / 2)
    const end = row.at(-1)!.x + row.at(-1)!.width
    if (width - end >= gap) ways.push(end + gap / 2)
    return ways
  }

  // From the first row with a plot in it down to the last (or, with no entrance to
  // reach, the last with a plot in it): where each walk goes, and where it crosses
  // to the next.
  const first = gates.findIndex((xs) => xs.length > 0)
  const end = entrance === undefined ? gates.findLastIndex((xs) => xs.length > 0) : last
  const walks: number[][] = rows.map(() => [])
  for (let r = first; r <= end; r++) {
    walks[r].push(...gates[r])
    if (r === end) {
      if (entrance !== undefined) walks[r].push(entrance)
      continue
    }
    // The next walk will need to reach its own gates anyway (and the entrance, if
    // it's the last): cross where that adds least to both walks, and, between
    // equals, nearest the middle of it all.
    const next =
      r + 1 === end && entrance !== undefined ? [...gates[r + 1], entrance] : gates[r + 1]
    const all = [...walks[r], ...next]
    const centre = all.reduce((sum, x) => sum + x, 0) / all.length
    const cost = (x: number): number =>
      beyond(walks[r], x) + beyond(next, x) + Math.abs(x - centre) * 0.001
    const down = waysThrough(rows[r + 1]).reduce((best, x) => (cost(x) < cost(best) ? x : best))
    walks[r].push(down)
    walks[r + 1].push(down)
    segments.push({ x1: down, y1: walkAt[r], x2: down, y2: walkAt[r + 1] })
  }

  rows.forEach((row, r) => {
    // The walk, from its first stop to its last.
    const xs = walks[r]
    if (xs.length > 0 && Math.max(...xs) - Math.min(...xs) >= 1) {
      segments.push({ x1: Math.min(...xs), y1: walkAt[r], x2: Math.max(...xs), y2: walkAt[r] })
    }
    // From each plot's gate down to it.
    for (const item of row) {
      if (!item.plot) continue
      const x = middle(item)
      segments.push({ x1: x, y1: item.y + item.height, x2: x, y2: walkAt[r] })
    }
  })
  // And out through the entrance.
  if (entrance !== undefined) {
    segments.push({ x1: entrance, y1: walkAt[last], x2: entrance, y2: height + pad.bottom })
  }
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

// Gravel: fine grains, lighter and darker than the gravel round them, scattered over
// a tile that repeats seamlessly.
export const GRAVEL_TILE = 24

function gravelTile(): { light: string; dark: string } {
  const random = randomFrom('gravel')
  let light = ''
  let dark = ''
  for (let i = 0; i < 90; i++) {
    const x = random() * GRAVEL_TILE
    const y = random() * GRAVEL_TILE
    const r = 0.35 + random() * 0.45
    // A grain near an edge comes back on the other side too.
    const grains = [-GRAVEL_TILE, 0, GRAVEL_TILE]
      .flatMap((dx) => [-GRAVEL_TILE, 0, GRAVEL_TILE].map((dy) => [x + dx, y + dy]))
      .filter(([gx, gy]) => gx > -r && gx < GRAVEL_TILE + r && gy > -r && gy < GRAVEL_TILE + r)
      .map(
        ([gx, gy]) =>
          `M${fmt(gx - r)} ${fmt(gy)}a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(r * 2)} 0a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(-r * 2)} 0`
      )
      .join('')
    if (i % 2) light += grains
    else dark += grains
  }
  return { light, dark }
}

export const GRAVEL = gravelTile()

// A stepping stone: a flat, slightly tilted oval.
export interface Step {
  x: number
  y: number
  rx: number
  ry: number
  angle: number
}

// Stepping stones for `segments`, a path `across` wide: one every stride along the
// middle of each stretch, gravel showing between, each laid across the way you
// walk and a little different in size, tilt and place (the same each time). Where
// stretches meet, a stone that would crowd one already laid is left out.
export function pathSteps(segments: Segment[], across: number): Step[] {
  const stride = across * 1.6
  const steps: Step[] = []
  for (const { x1, y1, x2, y2 } of segments) {
    const length = Math.hypot(x2 - x1, y2 - y1)
    const count = Math.max(1, Math.round(length / stride))
    const random = randomFrom(`${x1},${y1},${x2},${y2}`)
    // Across the stretch: level on a path going down, upright on one going along.
    const crossways = x1 === x2 ? 0 : 90
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1)
      const x = x1 + (x2 - x1) * t + (random() - 0.5) * across * 0.1
      const y = y1 + (y2 - y1) * t + (random() - 0.5) * across * 0.1
      if (steps.some((step) => Math.hypot(step.x - x, step.y - y) < stride * 0.7)) continue
      const size = across * (0.34 + random() * 0.06)
      steps.push({
        x,
        y,
        rx: size,
        ry: size * (0.66 + random() * 0.14),
        angle: crossways + (random() - 0.5) * 30
      })
    }
  }
  return steps
}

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
