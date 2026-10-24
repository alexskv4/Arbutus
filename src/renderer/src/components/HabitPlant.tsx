import type { PlantKind } from '../greenhouse/habits'

// A habit's plant in its pot (the greenhouse). Five kinds: sprig, fern, tulip,
// cactus and sunflower. Each grows with all the care it's had (`stage`, 0 a sprout
// ... 4 in full flower) and wilts the more times in a row it's been missed
// (`thirst`, 0 ... 3): stems curl over until they hang past the rim, leaves droop
// and fade to brown, heads hang, leaves and petals drop, the soil dries and cracks.
// Colours come from the theme (--habit-*).

interface HabitPlantProps {
  kind: PlantKind
  stage: 0 | 1 | 2 | 3 | 4
  thirst: 0 | 1 | 2 | 3
  wateredToday: boolean
}

type Stage = HabitPlantProps['stage']
type Thirst = HabitPlantProps['thirst']

interface Point {
  x: number
  y: number
}

// Where the plant comes out of the soil.
const SOIL: Point = { x: 30, y: 50.5 }

// How each level of thirst shows. Stems curl over by up to BEND degrees (more and
// more towards the tip), starting from a LEAN; leaves swing towards hanging straight
// down by DROOP, narrow (CURL) and shrink (SHRINK); colours take on DRY percent of
// the dry colour.
const BEND = [0, 32, 90, 155]
const LEAN = [0, 4, 9, 14]
const DROOP = [0, 0.38, 0.75, 0.97]
const CURL = [1, 0.85, 0.68, 0.5]
const SHRINK = [1, 0.96, 0.9, 0.82]
const DRY = [0, 42, 72, 92]

const radians = (degrees: number): number => (degrees * Math.PI) / 180
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const fmt = (n: number): string => n.toFixed(2)

// A theme colour, faded towards the dry one as the plant gets thirsty.
const dried = (colour: string, thirst: Thirst, amount = 1): string =>
  `color-mix(in srgb, var(--habit-leaf-dry) ${DRY[thirst] * amount}%, var(${colour}))`

// A stem: points from `base`, `length` long, setting off at `start` degrees (0 is
// right, -90 up) and turning by `bend` degrees in all, mostly near the tip.
interface Stem {
  points: Point[]
  angles: number[]
}

function grow(base: Point, length: number, start: number, bend: number, steps = 14): Stem {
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
function along(stem: Stem, s: number): { at: Point; angle: number } {
  const f = Math.min(1, Math.max(0, s)) * (stem.points.length - 1)
  const i = Math.min(Math.floor(f), stem.points.length - 2)
  const t = f - i
  const [a, b] = [stem.points[i], stem.points[i + 1]]
  return {
    at: { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) },
    angle: lerp(stem.angles[i], stem.angles[i + 1], t)
  }
}

const tipOf = (stem: Stem): { at: Point; angle: number } => along(stem, 1)

const line = (stem: Stem): string =>
  'M' + stem.points.map((p) => `${fmt(p.x)} ${fmt(p.y)}`).join('L')

// A stem drawn as a shape `width` wide (tapering to `tipWidth`), for thick stems
// and strap leaves.
function ribbon(stem: Stem, width: number, tipWidth = 0): string {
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
function hang(angle: number, side: -1 | 1, droop: number): number {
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

interface LeafProps {
  at: Point
  angle: number
  length: number
  width: number
  fill: string
}

// A leaf from `at`, pointing at `angle`.
function Leaf({ at, angle, length, width, fill }: LeafProps): React.JSX.Element {
  return (
    <path
      d={`M0 0Q${fmt(length * 0.45)} ${fmt(-width)} ${fmt(length)} 0Q${fmt(length * 0.45)} ${fmt(width)} 0 0Z`}
      transform={`translate(${fmt(at.x)} ${fmt(at.y)}) rotate(${fmt(angle)})`}
      fill={fill}
    />
  )
}

// A pair of leaves on a stem, `s` of the way up, drooping with thirst.
function LeafPair(props: {
  stem: Stem
  s: number
  length: number
  breadth: number
  thirst: Thirst
  spread?: number
}): React.JSX.Element {
  const { stem, s, length, breadth, thirst, spread = 55 } = props
  const { at, angle } = along(stem, s)
  const size = length * SHRINK[thirst]
  return (
    <>
      {([-1, 1] as const).map((side) => (
        <Leaf
          key={side}
          at={at}
          angle={hang(angle + side * spread, side, DROOP[thirst])}
          length={size}
          width={size * breadth * CURL[thirst]}
          fill={dried(side === 1 ? '--habit-leaf-light' : '--habit-leaf', thirst)}
        />
      ))}
    </>
  )
}

// A flower of round petals.
function Blossom(props: {
  at: Point
  size: number
  thirst: Thirst
  petal: string
  centre: string
}): React.JSX.Element {
  const { at, size, thirst, petal, centre } = props
  // Thirsty flowers lose petals.
  const petals = [0, 72, 144, 216, 288].filter(
    (_, i) => thirst < 2 || i % 2 === 0 || (thirst === 2 && i === 1)
  )
  return (
    <g transform={`translate(${fmt(at.x)} ${fmt(at.y)})`}>
      {petals.map((angle) => (
        <circle
          key={angle}
          cx={fmt(size * 1.2 * Math.cos(radians(angle)))}
          cy={fmt(size * 1.2 * Math.sin(radians(angle)))}
          r={fmt(size)}
          fill={dried(petal, thirst, 0.8)}
        />
      ))}
      <circle r={fmt(size * 0.75)} fill={dried(centre, thirst, 0.5)} />
    </g>
  )
}

interface KindProps {
  stage: Stage
  thirst: Thirst
}

// Sprig: a leafy stem, pairs of leaves up it, flowering at the top.
function Sprig({ stage, thirst }: KindProps): React.JSX.Element {
  const stem = grow(SOIL, [9, 16, 24, 31, 35][stage], -90 + LEAN[thirst], BEND[thirst])
  const pairs = [1, 2, 3, 4, 4][stage]
  const leaf = [5, 7, 8, 9, 9.5][stage]
  const tip = tipOf(stem)
  const top = along(stem, 0.85)
  const leafEnd = (side: -1 | 1): Point => {
    const angle = hang(top.angle + side * 55, side, DROOP[thirst])
    const length = leaf * 0.88 * SHRINK[thirst]
    return {
      x: top.at.x + Math.cos(radians(angle)) * length,
      y: top.at.y + Math.sin(radians(angle)) * length
    }
  }
  return (
    <>
      <path
        d={line(stem)}
        fill="none"
        stroke={dried('--habit-stem', thirst, 0.8)}
        strokeWidth={1.2 + stage * 0.3}
        strokeLinecap="round"
      />
      {Array.from({ length: pairs }, (_, i) => {
        const s = pairs === 1 ? 0.9 : 0.3 + (0.55 * i) / (pairs - 1)
        return (
          <LeafPair
            key={i}
            stem={stem}
            s={s}
            length={leaf * (1 - 0.2 * (s - 0.3))}
            breadth={0.42}
            thirst={thirst}
          />
        )
      })}
      {stage > 0 && (
        <Leaf
          at={tip.at}
          angle={hang(tip.angle, 1, DROOP[thirst] * 0.85)}
          length={leaf * 0.7 * SHRINK[thirst]}
          width={leaf * 0.7 * 0.42 * CURL[thirst]}
          fill={dried('--habit-leaf-light', thirst)}
        />
      )}
      {stage === 4 && (
        <>
          <Blossom
            at={tip.at}
            size={1.5}
            thirst={thirst}
            petal="--habit-flower"
            centre="--habit-flower-centre"
          />
          {thirst < 3 && (
            <>
              <Blossom
                at={leafEnd(-1)}
                size={1.4}
                thirst={thirst}
                petal="--habit-flower"
                centre="--habit-flower-centre"
              />
              <Blossom
                at={leafEnd(1)}
                size={1.4}
                thirst={thirst}
                petal="--habit-flower"
                centre="--habit-flower-centre"
              />
            </>
          )}
        </>
      )}
    </>
  )
}

// Fern: fronds fanning out from the middle, a fiddlehead uncurling when it's big.
function Fern({ stage, thirst }: KindProps): React.JSX.Element {
  const count = [2, 3, 5, 6, 7][stage]
  const length = [8, 12, 16, 19, 21][stage]
  return (
    <>
      {Array.from({ length: count }, (_, i) => {
        // A young fern's few fronds stand up; more of them fan out wider.
        const fan = Math.min(60, 18 + count * 7)
        const start = -90 - fan + (2 * fan * i) / (count - 1)
        const side: -1 | 1 = start < -90 ? -1 : 1
        // Fronds arch outwards naturally, and collapse over the rim when dry.
        const frond = grow(
          SOIL,
          length * (Math.abs(start + 90) < 20 ? 1.1 : 1) * SHRINK[thirst],
          start + side * LEAN[thirst],
          side * (35 + BEND[thirst] * 0.8)
        )
        const leaflets = Math.round(length / 2.2)
        const colour = i % 2 ? '--habit-leaf-light' : '--habit-leaf'
        return (
          <g key={i}>
            <path
              d={line(frond)}
              fill="none"
              stroke={dried('--habit-stem', thirst, 0.8)}
              strokeWidth={0.8}
              strokeLinecap="round"
            />
            {Array.from({ length: leaflets }, (_, k) => {
              const s = (k + 1) / (leaflets + 0.5)
              const { at, angle } = along(frond, s)
              const size = (2.6 + stage * 0.35) * (1 - s * 0.6) * SHRINK[thirst]
              return ([-1, 1] as const).map((leafSide) => (
                <Leaf
                  key={`${k}${leafSide}`}
                  at={at}
                  angle={hang(angle + leafSide * 62, leafSide, DROOP[thirst] * 0.9)}
                  length={size}
                  width={size * 0.45 * CURL[thirst]}
                  fill={dried(colour, thirst)}
                />
              ))
            })}
          </g>
        )
      })}
      {stage === 4 && thirst < 2 && (
        // A fiddlehead: a new frond still curled up.
        <path
          d="M30 50.5C30 46 30.5 43.5 32.4 43.2C34.2 43 34.4 45.3 32.8 45.6C31.8 45.8 31.5 44.8 32.2 44.5"
          fill="none"
          stroke={dried('--habit-leaf-light', thirst)}
          strokeWidth={1.1}
          strokeLinecap="round"
        />
      )}
    </>
  )
}

// Tulip: strap leaves from the bulb, then a stem with a bud that opens into a cup.
function Tulip({ stage, thirst }: KindProps): React.JSX.Element {
  const leafLength = [7, 11, 14, 16, 17][stage] * SHRINK[thirst]
  const leaves = [
    { start: -118, side: -1 as const, colour: '--habit-leaf' },
    { start: -64, side: 1 as const, colour: '--habit-leaf-light' },
    ...(stage >= 2 ? [{ start: -96, side: -1 as const, colour: '--habit-leaf-light' }] : [])
  ]
  const heads =
    stage < 2
      ? []
      : [
          { length: [0, 0, 16, 24, 27][stage], start: -88, size: stage === 4 ? 1.25 : 1 },
          ...(stage === 4 ? [{ length: 19, start: -104, size: 0.95 }] : [])
        ]
  return (
    <>
      {heads.map((head, i) => {
        const stem = grow(
          SOIL,
          head.length * SHRINK[thirst],
          head.start + LEAN[thirst],
          BEND[thirst] * (i ? 0.85 : 1)
        )
        const tip = tipOf(stem)
        return (
          <g key={i}>
            <path
              d={line(stem)}
              fill="none"
              stroke={dried('--habit-stem', thirst, 0.8)}
              strokeWidth={1.4}
              strokeLinecap="round"
            />
            <g
              transform={`translate(${fmt(tip.at.x)} ${fmt(tip.at.y)}) rotate(${fmt(tip.angle)}) scale(${head.size})`}
            >
              {stage === 2 ? (
                <ellipse cx="2.6" rx="3" ry="1.7" fill={dried('--habit-leaf-light', thirst)} />
              ) : (
                <>
                  <path
                    d="M0 0C-0.3 -3.6 3 -4.4 6.2 -3.3L5.1 0L6.2 3.3C3 4.4 -0.3 3.6 0 0Z"
                    fill={dried('--habit-tulip', thirst, 0.8)}
                  />
                  <path
                    d="M0.3 0C1.5 -1.8 4 -1.6 6.4 0C4 1.6 1.5 1.8 0.3 0Z"
                    fill={dried('--habit-tulip-light', thirst, 0.8)}
                  />
                </>
              )}
            </g>
          </g>
        )
      })}
      {leaves.map((leaf, i) => {
        const stem = grow(
          SOIL,
          leafLength,
          leaf.start + leaf.side * LEAN[thirst],
          leaf.side * (18 + BEND[thirst] * 0.9)
        )
        return (
          <path
            key={i}
            d={ribbon(stem, 2.6 + stage * 0.25, 0.3)}
            fill={dried(leaf.colour, thirst)}
          />
        )
      })}
    </>
  )
}

// Cactus: a column that grows arms, then flowers on top. Thirsty, it shrivels and
// slumps over.
function Cactus({ stage, thirst }: KindProps): React.JSX.Element {
  const width = [6, 8, 10, 11, 12][stage] * [1, 0.86, 0.72, 0.58][thirst]
  const body = grow(SOIL, [7, 12, 17, 22, 25][stage], -90 + LEAN[thirst] * 1.4, BEND[thirst] * 0.45)
  const fill = dried('--habit-cactus', thirst)
  const tip = tipOf(body)
  const arms = [
    ...(stage >= 3 ? [{ s: 0.45, start: 180, side: -1, length: [0, 0, 0, 6, 8][stage] }] : []),
    ...(stage >= 4 ? [{ s: 0.62, start: 0, side: 1, length: 6.5 }] : [])
  ]
  // Spines: little ticks along both sides.
  const spines = Array.from({ length: Math.round(body.points.length / 2) }, (_, k) => {
    const { at, angle } = along(body, (k + 0.5) / Math.round(body.points.length / 2))
    return ([-1, 1] as const).map((side) => {
      const normal = radians(angle + side * 90)
      const x = at.x + Math.cos(normal) * (width / 2)
      const y = at.y + Math.sin(normal) * (width / 2)
      return `M${fmt(x)} ${fmt(y)}l${fmt(Math.cos(normal) * 1.1)} ${fmt(Math.sin(normal) * 1.1)}`
    })
  }).flat()
  return (
    <>
      {arms.map((arm, i) => {
        const { at, angle } = along(body, arm.s)
        const normal = radians(angle + arm.side * 90)
        const from = {
          x: at.x + Math.cos(normal) * (width / 2 - 1),
          y: at.y + Math.sin(normal) * (width / 2 - 1)
        }
        // Arms turn up when healthy, and sag down when dry.
        const stem = grow(
          from,
          arm.length,
          angle + arm.side * 90,
          -arm.side * (95 - [0, 50, 120, 170][thirst])
        )
        const end = tipOf(stem)
        return (
          <g key={i}>
            <path d={ribbon(stem, width * 0.55, width * 0.5)} fill={fill} />
            <circle cx={fmt(end.at.x)} cy={fmt(end.at.y)} r={fmt(width * 0.25)} fill={fill} />
          </g>
        )
      })}
      <path d={ribbon(body, width, width * 0.92)} fill={fill} />
      <circle cx={fmt(tip.at.x)} cy={fmt(tip.at.y)} r={fmt(width * 0.46)} fill={fill} />
      {/* Ribs, deeper as it shrivels. */}
      <path
        d={line(body)}
        fill="none"
        stroke={dried('--habit-cactus-light', thirst)}
        strokeWidth={0.6 + thirst * 0.35}
        strokeLinecap="round"
      />
      <path
        d={spines.join('')}
        stroke="var(--habit-spine)"
        strokeWidth={0.45}
        strokeLinecap="round"
      />
      {stage === 4 && thirst < 3 && (
        <Blossom
          at={{
            x: tip.at.x + Math.cos(radians(tip.angle)) * width * 0.4,
            y: tip.at.y + Math.sin(radians(tip.angle)) * width * 0.4
          }}
          size={1.4}
          thirst={thirst}
          petal="--habit-cactus-flower"
          centre="--habit-flower-centre"
        />
      )}
    </>
  )
}

// Sunflower: a tall stem with broad leaves; a bud, then a big head that hangs when dry.
function Sunflower({ stage, thirst }: KindProps): React.JSX.Element {
  const stem = grow(SOIL, [10, 17, 25, 33, 37][stage], -90 + LEAN[thirst], BEND[thirst])
  const tip = tipOf(stem)
  const leaves = [
    { s: 0.28, side: -1 as const },
    { s: 0.5, side: 1 as const },
    { s: 0.7, side: -1 as const }
  ].slice(0, [1, 2, 2, 3, 3][stage])
  const leaf = [5, 7, 8.5, 9.5, 10][stage]
  const petals = Array.from({ length: 12 }, (_, i) => i * 30).filter(
    (_, i) => thirst < 2 || (thirst === 2 ? i % 3 !== 0 : i % 2 === 0)
  )
  return (
    <>
      <path d={ribbon(stem, 1.6 + stage * 0.3, 1.1)} fill={dried('--habit-stem', thirst, 0.8)} />
      {leaves.map(({ s, side }) => {
        const { at, angle } = along(stem, s)
        const size = leaf * SHRINK[thirst]
        return (
          <Leaf
            key={s}
            at={at}
            angle={hang(angle + side * 60, side, DROOP[thirst])}
            length={size}
            width={size * 0.55 * CURL[thirst]}
            fill={dried(side === 1 ? '--habit-leaf-light' : '--habit-leaf', thirst)}
          />
        )
      })}
      {stage === 3 && (
        <g
          transform={`translate(${fmt(tip.at.x)} ${fmt(tip.at.y)}) rotate(${fmt(tip.angle + 90)})`}
        >
          <circle r="2.8" fill={dried('--habit-leaf', thirst)} />
          <path
            d="M-2.6 -0.5L-1.5 -3.2L0 -1.5L1.5 -3.2L2.6 -0.5"
            fill={dried('--habit-leaf-light', thirst)}
          />
        </g>
      )}
      {stage === 4 && (
        // The head faces along the stem: up when well, down when it hangs.
        <g
          transform={`translate(${fmt(tip.at.x)} ${fmt(tip.at.y)}) rotate(${fmt(tip.angle + 90)})`}
        >
          {petals.map((angle) => (
            <ellipse
              key={angle}
              cx={fmt(5.2 * Math.cos(radians(angle)))}
              cy={fmt(5.2 * Math.sin(radians(angle)) - 1)}
              rx="2.4"
              ry="1.2"
              transform={`rotate(${angle} ${fmt(5.2 * Math.cos(radians(angle)))} ${fmt(5.2 * Math.sin(radians(angle)) - 1)})`}
              fill={dried('--habit-sunflower', thirst, 0.85)}
            />
          ))}
          <circle cy="-1" r="3.6" fill={dried('--habit-sunflower-centre', thirst, 0.4)} />
        </g>
      )}
    </>
  )
}

const KINDS: Record<PlantKind, (props: KindProps) => React.JSX.Element> = {
  sprig: Sprig,
  fern: Fern,
  tulip: Tulip,
  cactus: Cactus,
  sunflower: Sunflower
}

// What's fallen off a thirsty plant: on the soil, and on the ground by the pot.
const FALLEN = [
  { x: 23, y: 50.2, angle: 12, length: 4 },
  { x: 7, y: 70.6, angle: -6, length: 4.5 },
  { x: 37, y: 50.6, angle: 160, length: 3.6 },
  { x: 49, y: 70.8, angle: 190, length: 4 }
]

function HabitPlant({ kind, stage, thirst, wateredToday }: HabitPlantProps): React.JSX.Element {
  const Plant = KINDS[kind]
  const soil = wateredToday
    ? 'var(--habit-soil-wet)'
    : thirst >= 2
      ? `color-mix(in srgb, var(--habit-soil-dry) ${thirst === 3 ? 85 : 50}%, var(--habit-soil))`
      : 'var(--habit-soil)'
  return (
    <svg className="habit-plant" viewBox="0 0 60 72" aria-hidden="true">
      {/* The pot. */}
      <path d="M14 54L46 54L43 70Q43 71 42 71L18 71Q17 71 17 70Z" fill="var(--habit-pot)" />
      <rect x="12" y="49.5" width="36" height="6" rx="1.5" fill="var(--habit-pot-rim)" />
      <ellipse cx={SOIL.x} cy={SOIL.y} rx="15" ry="2" fill={soil} />
      {thirst === 3 && (
        // Dry, cracked soil.
        <path
          d="M19 50.6L22 50.2L24 50.9M34 50.3L36.5 50.8L39 50.4"
          fill="none"
          stroke="var(--habit-soil)"
          strokeWidth="0.45"
        />
      )}

      <Plant stage={stage} thirst={thirst} />

      {FALLEN.slice(0, [0, 0, 1, 4][thirst]).map((leaf, i) => (
        <Leaf
          key={i}
          at={{ x: leaf.x, y: leaf.y }}
          angle={leaf.angle}
          length={leaf.length}
          width={1.3}
          fill="var(--habit-leaf-dead)"
        />
      ))}

      {/* A drop of water: watered today. */}
      {wateredToday && (
        <path
          d="M52 36Q55 40.5 55 42.5A3 3 0 0 1 49 42.5Q49 40.5 52 36Z"
          fill="var(--habit-water)"
        />
      )}
    </svg>
  )
}

export default HabitPlant
