import { getStroke } from 'perfect-freehand'

// Handwritten notes are SVG files (.ink.svg), so any browser or image viewer shows
// them. Pages are stacked top to bottom, each a <g class="page">; each stroke is a
// filled <path> that also keeps the pen points it was drawn from (data-points:
// "x,y,pressure" in page units), so Garden can erase and redraw it later.

// A US Letter page at 96 dpi, in page units.
export const PAGE_WIDTH = 816
export const PAGE_HEIGHT = 1056
const PAGE_GAP = 24
const PAPER = '#ffffff'

// The theme's ink colour. Viewers outside Garden draw it black.
export const INK = 'currentColor'

export interface Stroke {
  // [x, y, pressure] in page units, pressure from 0 to 1.
  points: number[][]
  color: string
  // The pen's width at full pressure, in page units.
  size: number
  // Pressure made up from the speed (mouse), rather than read from a pen.
  simulated: boolean
  // The outline, as an SVG path.
  d: string
  // Its bounds, for finding what the eraser touches. Not saved.
  box: { left: number; top: number; right: number; bottom: number }
}

// A picture on a page, under the ink. `href` links an image file, relative to the
// note (usually one saved next to it), as written in the file; x, y, width and
// height are in page units.
export interface InkImage {
  href: string
  x: number
  y: number
  width: number
  height: number
}

export interface InkPage {
  images: InkImage[]
  strokes: Stroke[]
  // Anything else on the page, from another program, kept as it was. Not shown.
  extra: string[]
}

export const emptyPage = (): InkPage => ({ images: [], strokes: [], extra: [] })

// Whether a page has nothing on it.
export const isBlank = (page: InkPage): boolean =>
  !page.images.length && !page.strokes.length && !page.extra.length

// What's printed on the paper. Saved on the <svg> (data-paper), and drawn on each
// page as one path (class="rules") under the ink, so other viewers show it too.
export const PAPERS = ['plain', 'lined', 'grid', 'dotted'] as const
export type Paper = (typeof PAPERS)[number]
const RULE_COLOR = '#c9d3e0'

export interface Rules {
  d: string
  width: number
}

// The rules for `paper`: lines 32 apart below a top margin; a grid, or dots where
// its lines would cross, 24 apart (about a quarter inch).
function makeRules(paper: Paper): Rules | null {
  const steps = (from: number, to: number, step: number): number[] =>
    Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step)
  if (paper === 'lined') {
    const d = steps(96, PAGE_HEIGHT - 32, 32).map((y) => `M0 ${y}H${PAGE_WIDTH}`)
    return { d: d.join(''), width: 1 }
  }
  const xs = steps(24, PAGE_WIDTH - 24, 24)
  const ys = steps(24, PAGE_HEIGHT - 24, 24)
  if (paper === 'grid') {
    const d = [
      ...xs.map((x) => `M${x} 0V${PAGE_HEIGHT}`),
      ...ys.map((y) => `M0 ${y}H${PAGE_WIDTH}`)
    ]
    return { d: d.join(''), width: 0.75 }
  }
  if (paper === 'dotted') {
    // Each dot a line of no length, which a round end draws as a dot.
    return { d: ys.flatMap((y) => xs.map((x) => `M${x} ${y}h0`)).join(''), width: 2.5 }
  }
  return null
}

const RULES = new Map(PAPERS.map((paper) => [paper, makeRules(paper)]))
export const rulesOf = (paper: Paper): Rules | null => RULES.get(paper) ?? null

const isPaper = (value: string | null): value is Paper => PAPERS.includes(value as Paper)

// How much pressure changes a line's width: none at 0, from half to one and a half
// times at 1 (perfect-freehand's thinning).
const THINNING = 0.5

// How wide (as a radius) a pen of `size` draws at `pressure`: perfect-freehand's
// own formula, so the line drawn live (InkEditor) and the outline saved match.
export const radiusAt = (size: number, pressure: number): number =>
  size * (0.5 - THINNING * (0.5 - pressure))

// The pressure a point is drawn with, given the point before it (null for the
// first). A pen's own pressure jitters from one sample to the next, which makes
// the width wobble and the edges look rough, so it's eased. A mouse has none, so
// it's made up from the speed, as perfect-freehand does: faster, thinner. Worked
// out once, as each point comes in, and saved with it: the stroke never changes
// shape after it's drawn.
export function pressureAt(
  before: number[] | null,
  x: number,
  y: number,
  raw: number,
  size: number,
  simulated: boolean
): number {
  if (!before) return simulated ? 0.5 : raw
  if (!simulated) return before[2] + (raw - before[2]) * 0.3
  const speed = Math.min(1, Math.hypot(x - before[0], y - before[1]) / size)
  return Math.min(1, before[2] + (Math.min(1, 1 - speed) - before[2]) * (speed * 0.275))
}

// The outline of a finished stroke through `points` (each with the pressure it was
// drawn with: pressureAt). Exactly through the points, not smoothed behind them
// (streamline 0), so it lands where the live line was drawn.
export function outline(points: number[][], size: number): string {
  const shape = getStroke(points, {
    size,
    thinning: THINNING,
    smoothing: 0.5,
    streamline: 0,
    simulatePressure: false,
    last: true
  })
  return pathOf(shape)
}

// A closed, smooth path round an outline's points: from midpoint to midpoint, each
// curve bending towards the point between them. (Not "T" curves, whose bends are
// each copied from the last: small errors build up along the edge and it ripples.)
function pathOf(shape: number[][]): string {
  if (shape.length < 4) return ''
  const n = (value: number): string => (Math.round(value * 100) / 100).toString()
  const mid = (a: number[], b: number[]): string =>
    `${n((a[0] + b[0]) / 2)},${n((a[1] + b[1]) / 2)}`
  let d = `M${mid(shape[shape.length - 1], shape[0])}`
  for (let i = 0; i < shape.length; i++) {
    const [point, after] = [shape[i], shape[(i + 1) % shape.length]]
    d += `Q${n(point[0])},${n(point[1])} ${mid(point, after)}`
  }
  return d + 'Z'
}

export function makeStroke(
  points: number[][],
  color: string,
  size: number,
  simulated: boolean
): Stroke {
  return {
    points,
    color,
    size,
    simulated,
    d: outline(points, size),
    box: boxOf(points, size)
  }
}

function boxOf(points: number[][], size: number): Stroke['box'] {
  const xs = points.map((point) => point[0])
  const ys = points.map((point) => point[1])
  return {
    left: Math.min(...xs) - size,
    top: Math.min(...ys) - size,
    right: Math.max(...xs) + size,
    bottom: Math.max(...ys) + size
  }
}

// Whether the eraser, at (x, y) with `radius`, touches the stroke.
export function touches(stroke: Stroke, x: number, y: number, radius: number): boolean {
  const { box, points } = stroke
  if (x < box.left - radius || x > box.right + radius) return false
  if (y < box.top - radius || y > box.bottom + radius) return false
  const reach = radius + stroke.size / 2
  if (points.length === 1) return Math.hypot(points[0][0] - x, points[0][1] - y) <= reach
  for (let i = 0; i < points.length - 1; i++) {
    if (toSegment(x, y, points[i], points[i + 1]) <= reach) return true
  }
  return false
}

function toSegment(x: number, y: number, a: number[], b: number[]): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
  const length = dx * dx + dy * dy
  const t = length ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / length)) : 0
  return Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y)
}

// A handwritten note's pages. Throws if the file isn't SVG at all, so the editor
// never saves over something it couldn't read.
// Its paper is null if the file doesn't say (one just planted).
export function parseInk(text: string): { pages: InkPage[]; paper: Paper | null } {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  if (doc.querySelector('parsererror') || doc.documentElement.localName !== 'svg') {
    throw new Error('This handwritten note isn’t an SVG file Garden can read.')
  }
  const serializer = new XMLSerializer()
  const pages: InkPage[] = []
  for (const group of doc.documentElement.children) {
    if (group.localName !== 'g' || !group.classList.contains('page')) continue
    const page = emptyPage()
    for (const child of group.children) {
      const stroke = child.localName === 'path' && strokeOf(child)
      const image = !stroke && child.localName === 'image' && imageOf(child)
      if (stroke) page.strokes.push(stroke)
      else if (image) page.images.push(image)
      else if (!child.matches('rect.paper, path.rules')) {
        page.extra.push(serializer.serializeToString(child))
      }
    }
    pages.push(page)
  }
  const paper = doc.documentElement.getAttribute('data-paper')
  return { pages: pages.length ? pages : [emptyPage()], paper: isPaper(paper) ? paper : null }
}

function strokeOf(path: Element): Stroke | null {
  const points = (path.getAttribute('data-points') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((point) => point.split(',').map(Number))
  if (!points.length || points.some((point) => point.length !== 3 || point.some(isNaN))) return null
  const size = Number(path.getAttribute('data-size')) || 3
  return {
    points,
    color: path.getAttribute('fill') ?? INK,
    size,
    simulated: path.getAttribute('data-simulated') === 'true',
    d: path.getAttribute('d') ?? '',
    box: boxOf(points, size)
  }
}

const XLINK = 'http://www.w3.org/1999/xlink'
const IMAGE_ATTRIBUTES = new Set(['href', 'xlink:href', 'x', 'y', 'width', 'height'])

// An <image> Garden can show and move: a link to a file (or an https address) and a
// plain box. Anything more (a transform, an embedded data: image...) stays as it was.
function imageOf(element: Element): InkImage | null {
  if ([...element.attributes].some((attribute) => !IMAGE_ATTRIBUTES.has(attribute.name))) {
    return null
  }
  const href = element.getAttribute('href') ?? element.getAttributeNS(XLINK, 'href') ?? ''
  if (!href || (/^[a-z][a-z0-9+.-]*:/i.test(href) && !/^https:\/\//i.test(href))) return null
  const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((name) =>
    Number(element.getAttribute(name) ?? 0)
  )
  if ([x, y, width, height].some(isNaN) || width <= 0 || height <= 0) return null
  return { href, x, y, width, height }
}

const escape = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

const round = (value: number, places: number): number => Number(value.toFixed(places))

// Each stroke's line in the file, made once: strokes never change, so saving after
// a new one only has to write out that one.
const written = new WeakMap<Stroke, string>()

function lineOf(stroke: Stroke): string {
  let line = written.get(stroke)
  if (line === undefined) {
    const points = stroke.points
      .map(([x, y, pressure]) => `${round(x, 1)},${round(y, 1)},${round(pressure, 2)}`)
      .join(' ')
    const simulated = stroke.simulated ? ' data-simulated="true"' : ''
    line = `<path fill="${escape(stroke.color)}" d="${stroke.d}" data-size="${stroke.size}"${simulated} data-points="${points}"/>`
    written.set(stroke, line)
  }
  return line
}

// The file for `pages`. Blank pages at the end are left off, but there's always one.
export function serializeInk(pages: InkPage[], paper: Paper): string {
  let count = pages.length
  while (count > 1 && isBlank(pages[count - 1])) count--
  const kept = pages.slice(0, count)
  const height = count * PAGE_HEIGHT + (count - 1) * PAGE_GAP
  const rules = rulesOf(paper)
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE_WIDTH}" height="${height}" viewBox="0 0 ${PAGE_WIDTH} ${height}" data-paper="${paper}">`
  ]
  kept.forEach((page, index) => {
    lines.push(`<g class="page" transform="translate(0 ${index * (PAGE_HEIGHT + PAGE_GAP)})">`)
    lines.push(
      `<rect class="paper" width="${PAGE_WIDTH}" height="${PAGE_HEIGHT}" fill="${PAPER}"/>`
    )
    if (rules) {
      lines.push(
        `<path class="rules" d="${rules.d}" fill="none" stroke="${RULE_COLOR}" stroke-width="${rules.width}" stroke-linecap="round"/>`
      )
    }
    for (const { href, x, y, width, height } of page.images) {
      const box = [x, y, width, height].map((value) => round(value, 1))
      lines.push(
        `<image href="${escape(href)}" x="${box[0]}" y="${box[1]}" width="${box[2]}" height="${box[3]}"/>`
      )
    }
    for (const stroke of page.strokes) lines.push(lineOf(stroke))
    lines.push(...page.extra)
    lines.push('</g>')
  })
  lines.push('</svg>', '')
  return lines.join('\n')
}
