// What every plant set (plants/index.ts) grows its plants from: stems that grow
// and curl, and how much each level of thirst shows. The shapes drawn on them
// (leaves, flowers) are in shapes.tsx.

export type Stage = 0 | 1 | 2 | 3 | 4
export type Thirst = 0 | 1 | 2 | 3

// What a plant is drawn from: how grown it is (0 a sprout ... 4 in full flower)
// and how thirsty (0 fine ... 3 as wilted as it gets).
export interface PlantProps {
  stage: Stage
  thirst: Thirst
}

export interface Point {
  x: number
  y: number
}

// Where the plant comes out of the soil, in the pot's 60×72 picture.
export const SOIL: Point = { x: 30, y: 50.5 }

// How each level of thirst shows. Stems curl over by up to BEND degrees (more and
// more towards the tip), starting from a LEAN; leaves swing towards hanging straight
// down by DROOP, narrow (CURL) and shrink (SHRINK); colours take on DRY percent of
// the dry colour.
export const BEND = [0, 32, 90, 155]
export const LEAN = [0, 4, 9, 14]
export const DROOP = [0, 0.38, 0.75, 0.97]
export const CURL = [1, 0.85, 0.68, 0.5]
export const SHRINK = [1, 0.96, 0.9, 0.82]
export const DRY = [0, 42, 72, 92]

export const radians = (degrees: number): number => (degrees * Math.PI) / 180
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
export const fmt = (n: number): string => n.toFixed(2)

// A theme colour, faded towards the dry one as the plant gets thirsty.
export const dried = (colour: string, thirst: Thirst, amount = 1): string =>
  `color-mix(in srgb, var(--habit-leaf-dry) ${DRY[thirst] * amount}%, var(${colour}))`

// A stem: points from `base`, `length` long, setting off at `start` degrees (0 is
// right, -90 up) and turning by `bend` degrees in all, mostly near the tip.
export interface Stem {
  points: Point[]
  angles: number[]
}

export function grow(base: Point, length: number, start: number, bend: number, steps = 14): Stem {
  const points = [base]
  const angles = [start]
  let at = base
  for (let k = 1; k <= steps; k++) {
    const angle = start + bend * (k / steps) ** 1.6
    at = {
      x: at.x + (Math.cos(radians(angle)) * length) / steps,
      y: at.y + (Math.sin(radians(angle)) * length) / steps
    }
    points.push(at)
    angles.push(angle)
  }
  return { points, angles }
}

// A point `s` (0 to 1) of the way along a stem, and which way the stem runs there.
export function along(stem: Stem, s: number): { at: Point; angle: number } {
  const f = Math.min(1, Math.max(0, s)) * (stem.points.length - 1)
  const i = Math.min(Math.floor(f), stem.points.length - 2)
  const t = f - i
  const [a, b] = [stem.points[i], stem.points[i + 1]]
  return {
    at: { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) },
    angle: lerp(stem.angles[i], stem.angles[i + 1], t)
  }
}

export const tipOf = (stem: Stem): { at: Point; angle: number } => along(stem, 1)

export const line = (stem: Stem): string =>
  'M' + stem.points.map((p) => `${fmt(p.x)} ${fmt(p.y)}`).join('L')

// A stem drawn as a shape `width` wide (tapering to `tipWidth`), for thick stems
// and strap leaves.
export function ribbon(stem: Stem, width: number, tipWidth = 0): string {
  const left: string[] = []
  const right: string[] = []
  stem.points.forEach((p, k) => {
    const t = k / (stem.points.length - 1)
    const half = lerp(width, tipWidth, t ** 1.3) / 2
    const normal = radians(stem.angles[k] + 90)
    left.push(`${fmt(p.x + Math.cos(normal) * half)} ${fmt(p.y + Math.sin(normal) * half)}`)
    right.unshift(`${fmt(p.x - Math.cos(normal) * half)} ${fmt(p.y - Math.sin(normal) * half)}`)
  })
  return `M${left.join('L')}L${right.join('L')}Z`
}

// Which way a leaf on `side` (-1 left, 1 right) points as it droops: from `angle`
// towards hanging straight down, swinging outwards round the side rather than up
// and over the top.
export function hang(angle: number, side: -1 | 1, droop: number): number {
  let a = angle
  if (side === 1) {
    while (a > 85) a -= 360
    while (a < -275) a += 360
    return lerp(a, 85, droop)
  }
  while (a < 95) a += 360
  while (a > 455) a -= 360
  return lerp(a, 95, droop)
}
