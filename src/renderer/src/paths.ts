// Stone paths through the garden view (GardenView): stepping stones down the gaps
// between plots, round the inside of each plot's fence, and up to every plot's gate.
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

// A stretch of path: a straight line `width` wide.
export interface Segment {
  x1: number
  y1: number
  x2: number
  y2: number
  width: number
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
      segments.push({ x1: 0, y1: below[r], x2: width, y2: below[r], width: gap })
    }
    // From each plot's gate down to the walk below its row (unless it's right on it).
    for (const item of row) {
      const gate = item.y + item.height
      if (!item.plot || below[r] - gate < 1) continue
      const x = item.x + item.width / 2
      segments.push({ x1: x, y1: gate, x2: x, y2: below[r], width: gap * 0.65 })
    }
  })
  // The bottom walk, and the sides joining the walks between rows down to it, last:
  // inside its parent a plot has less room round its edge than in its own view, so
  // only these differ between the two, and laid after the rest they leave the
  // stones between the plots the same in both.
  if (rows.length > 1) {
    segments.push(
      { x1: left, y1: below[0], x2: left, y2: bottom, width: pad.left },
      { x1: right, y1: below[0], x2: right, y2: bottom, width: pad.right }
    )
    // Each walk between rows carried on out to the sides.
    for (const y of below.slice(0, -1)) {
      segments.push(
        { x1: left, y1: y, x2: 0, y2: y, width: gap },
        { x1: width, y1: y, x2: right, y2: y, width: gap }
      )
    }
  }
  segments.push({ x1: left, y1: bottom, x2: right, y2: bottom, width: pad.bottom })
  return segments
}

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

const fmt = (n: number): string => n.toFixed(1)

// An irregular, rounded stone around (x, y): `across` wide and `along` long,
// turned to `angle` (radians).
function stone(
  x: number,
  y: number,
  across: number,
  along: number,
  angle: number,
  random: () => number
): string {
  const corners = 7
  const points = Array.from({ length: corners }, (_, i) => {
    const turn = (i / corners) * Math.PI * 2 + random() * 0.5
    const reach = 0.78 + random() * 0.27
    const px = Math.cos(turn) * across * reach
    const py = Math.sin(turn) * along * reach
    return {
      x: x + px * Math.cos(angle) - py * Math.sin(angle),
      y: y + px * Math.sin(angle) + py * Math.cos(angle)
    }
  })
  // Rounded: curves through the middles of the sides, with the corners as controls.
  const middle = (a: { x: number; y: number }, b: { x: number; y: number }): string =>
    `${fmt((a.x + b.x) / 2)} ${fmt((a.y + b.y) / 2)}`
  let d = `M${middle(points[corners - 1], points[0])}`
  for (let i = 0; i < corners; i++) {
    d += `Q${fmt(points[i].x)} ${fmt(points[i].y)} ${middle(points[i], points[(i + 1) % corners])}`
  }
  return d + 'Z'
}

export interface DrawnPaths {
  // The gravel under the stones: lines, to be stroked at each segment's width.
  gravel: { d: string; width: number }[]
  // The stones, and their shadows (the same stones, nudged down and right).
  stones: string
  shadows: string
}

// Stepping stones along `segments`. `seed` keeps each bed's stones the same every
// time it's drawn; each segment draws from its own sequence, so a segment's stones
// don't depend on the ones before it.
export function drawPaths(segments: Segment[], seed: string): DrawnPaths {
  const placed: { x: number; y: number; size: number }[] = []
  let stones = ''
  let shadows = ''
  for (const { x1, y1, x2, y2, width } of segments) {
    const length = Math.hypot(x2 - x1, y2 - y1)
    if (length < 1) continue
    const random = randomFrom(`${seed}:${fmt(x1)},${fmt(y1)},${fmt(x2)},${fmt(y2)}`)
    // Stones about half the path's width, a little apart.
    const size = Math.min(11, Math.max(4, width * 0.55))
    const step = size * 1.25
    const count = Math.max(1, Math.floor(length / step))
    const angle = Math.atan2(y2 - y1, x2 - x1)
    for (let k = 0; k < count; k++) {
      const t = count === 1 ? 0.5 : (k + 0.5) / count
      const wobble = (random() - 0.5) * size * 0.35
      const x = x1 + (x2 - x1) * t - Math.sin(angle) * wobble
      const y = y1 + (y2 - y1) * t + Math.cos(angle) * wobble
      const scale = 0.82 + random() * 0.32
      // Where paths meet, one stone is enough.
      if (
        placed.some((other) => Math.hypot(other.x - x, other.y - y) < (other.size + size) * 0.45)
      ) {
        random()
        continue
      }
      placed.push({ x, y, size })
      const across = (size / 2) * scale * 1.12
      const along = (size / 2) * scale * 0.86
      const turn = angle + (random() - 0.5) * 0.6
      // Draw the shape twice from the same numbers: once as the shadow, once on top.
      const state = random()
      const again = randomFrom(seed + state)
      const shapeRandom = randomFrom(seed + state)
      shadows += stone(x + 0.5, y + 0.8, across, along, turn, again)
      stones += stone(x, y, across, along, turn, shapeRandom)
    }
  }
  const widths = new Map<number, string>()
  for (const { x1, y1, x2, y2, width } of segments) {
    const key = Math.round(width)
    widths.set(key, (widths.get(key) ?? '') + `M${fmt(x1)} ${fmt(y1)}L${fmt(x2)} ${fmt(y2)}`)
  }
  return {
    gravel: [...widths].map(([width, d]) => ({ d, width: width * 0.7 })),
    stones,
    shadows
  }
}
