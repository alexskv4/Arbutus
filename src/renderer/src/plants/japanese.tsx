import {
  BEND,
  CURL,
  DROOP,
  LEAN,
  SHRINK,
  SOIL,
  along,
  dried,
  fmt,
  grow,
  hang,
  line,
  radians,
  ribbon,
  tipOf,
  type PlantProps,
  type Point,
  type Stem,
  type Thirst
} from './geometry'
import { Blossom, Leaf } from './shapes'

// A Japanese garden's plants (the Sakura theme's): cherry, bamboo, iris, bonsai
// and maple, in the same five places as the garden's (plants/index.ts). Like
// those, each grows with care and wilts when it's missed: branches sag, leaves
// droop and brown, blossom and leaves fall, pads of needles thin out.

// Which way a branch setting off at `angle` leans: right of straight up is 1.
const sideOf = (angle: number): -1 | 1 => (angle > -90 ? 1 : -1)

// A point `distance` on from `at` at `angle`.
const ahead = (at: Point, angle: number, distance: number): Point => ({
  x: at.x + Math.cos(radians(angle)) * distance,
  y: at.y + Math.sin(radians(angle)) * distance
})

// A branch from `s` of the way up `from`, setting off `offset` degrees from it,
// sagging outwards (more as it gets thirsty) by `sag` and BEND times `droop`.
function branch(
  from: Stem,
  s: number,
  offset: number,
  length: number,
  thirst: Thirst,
  sag = 10,
  droop = 0.8
): Stem {
  const { at, angle } = along(from, s)
  const start = angle + offset
  const side = sideOf(start)
  return grow(
    at,
    length * SHRINK[thirst],
    start + side * LEAN[thirst],
    side * (sag + BEND[thirst] * droop)
  )
}

// Sakura: a little cherry tree. Leaves first, then branches, then a cloud of
// blossom; dry, the branches sag and the blossom falls until it's bare.
export function Sakura({ stage, thirst }: PlantProps): React.JSX.Element {
  const trunk = grow(SOIL, [8, 13, 17, 20, 22][stage], -90 + LEAN[thirst] * 0.6, BEND[thirst] * 0.3)
  const branches = [
    { s: 0.55, offset: 42, length: 10 },
    { s: 0.68, offset: -48, length: 11 },
    { s: 0.98, offset: 14, length: 8 },
    { s: 0.86, offset: -20, length: 9 }
  ]
    .slice(0, [0, 1, 2, 3, 4][stage])
    .map((b) => branch(trunk, b.s, b.offset, b.length * (0.75 + stage * 0.08), thirst))
  const twigs = [trunk, ...branches]
  // Blossom on every twig's tip, and along it once it's in full flower; a thirsty
  // tree keeps fewer, and none at all when it's at its driest.
  const flowers =
    stage < 3 || thirst === 3
      ? []
      : twigs.flatMap((twig, i) =>
          (stage === 4 ? [1, 0.62] : [1])
            .filter((_, k) => thirst < 2 || (k === 0 && i % 2 === 0))
            .map((s) => ({ ...along(twig, s), key: `${i}-${s}` }))
        )
  return (
    <>
      <path d={ribbon(trunk, 1.4 + stage * 0.55, 0.8)} fill={dried('--habit-bark', thirst, 0.3)} />
      {branches.map((twig, i) => (
        <path
          key={i}
          d={line(twig)}
          fill="none"
          stroke={dried('--habit-bark', thirst, 0.3)}
          strokeWidth={0.6 + stage * 0.12}
          strokeLinecap="round"
        />
      ))}
      {/* Leaves while it's young, and on the green tips of a tree in flower. */}
      {twigs.map((twig, i) => {
        const tip = tipOf(twig)
        if (stage >= 3 && i % 2 === 0) return null
        return ([-1, 1] as const).map((side) => {
          const size = [4.5, 5.5, 5.5, 4.5, 4][stage] * SHRINK[thirst]
          return (
            <Leaf
              key={`${i}${side}`}
              at={tip.at}
              angle={hang(tip.angle + side * 40, side, DROOP[thirst])}
              length={size}
              width={size * 0.42 * CURL[thirst]}
              fill={dried(side === 1 ? '--habit-leaf-light' : '--habit-leaf', thirst)}
            />
          )
        })
      })}
      {flowers.map(({ at, angle, key }) => (
        // A cluster of three: one on the tip, two either side of it.
        <g key={key}>
          {[0, -1, 1].map((k) => (
            <Blossom
              key={k}
              at={k === 0 ? at : ahead(at, angle + k * 100, 2.2)}
              size={k === 0 ? 1.25 : 1.05}
              thirst={thirst}
              petal={k === 0 ? '--habit-blossom' : '--habit-blossom-light'}
              centre="--habit-blossom-centre"
            />
          ))}
        </g>
      ))}
    </>
  )
}

// Bamboo: a clump of culms, jointed, with sprays of long thin leaves near the top.
// Dry, the culms lean and arch over, and the leaves hang, yellow and fall.
export function Bamboo({ stage, thirst }: PlantProps): React.JSX.Element {
  const culms = [
    { start: -90, length: [8, 16, 24, 31, 36][stage] },
    { start: -101, length: [0, 0, 18, 24, 29][stage] },
    { start: -80, length: [0, 0, 0, 19, 24][stage] },
    { start: -110, length: [0, 0, 0, 0, 17][stage] }
  ].filter((culm) => culm.length > 0)
  return (
    <>
      {culms.map((culm, i) => {
        const side = sideOf(culm.start)
        const stem = grow(
          { x: SOIL.x + (culm.start + 90) * 0.12, y: SOIL.y },
          culm.length * SHRINK[thirst],
          culm.start + side * LEAN[thirst],
          side * BEND[thirst] * 0.6
        )
        const width = 1.5 + stage * 0.18
        const joints = Math.max(1, Math.round(culm.length / 6))
        // Leaves at the upper joints, fewer the thirstier it is.
        const sprays = Array.from({ length: joints }, (_, k) => (k + 1) / (joints + 0.4))
          .filter((s) => s > 0.4 || joints === 1)
          .filter((_, k) => thirst < 3 || k % 2 === 1)
        return (
          <g key={i}>
            <path
              d={ribbon(stem, width, width * 0.85)}
              fill={dried('--habit-bamboo', thirst, 0.7)}
            />
            {Array.from({ length: joints }, (_, k) => {
              const { at, angle } = along(stem, (k + 1) / (joints + 0.4))
              const across = radians(angle + 90)
              const half = width * 0.62
              return (
                <path
                  key={k}
                  d={`M${fmt(at.x - Math.cos(across) * half)} ${fmt(at.y - Math.sin(across) * half)}L${fmt(at.x + Math.cos(across) * half)} ${fmt(at.y + Math.sin(across) * half)}`}
                  stroke={dried('--habit-bamboo-node', thirst, 0.6)}
                  strokeWidth={0.7}
                  strokeLinecap="round"
                />
              )
            })}
            {sprays.map((s, k) => {
              const { at, angle } = along(stem, s)
              const leafSide: -1 | 1 = k % 2 ? -1 : 1
              return [0, 1].map((n) => {
                const size = (5.5 + stage * 0.6 - n * 1.2) * SHRINK[thirst]
                const sideNow: -1 | 1 = n ? (-leafSide as -1 | 1) : leafSide
                return (
                  <Leaf
                    key={`${k}${n}`}
                    at={at}
                    angle={hang(angle + sideNow * (48 + n * 18), sideNow, DROOP[thirst])}
                    length={size}
                    width={size * 0.2 * CURL[thirst]}
                    fill={dried(n ? '--habit-leaf' : '--habit-leaf-light', thirst)}
                  />
                )
              })
            })}
            {/* The newest leaves, at the top. */}
            {thirst < 3 && (
              <Leaf
                at={tipOf(stem).at}
                angle={hang(tipOf(stem).angle + side * 12, side, DROOP[thirst])}
                length={(4 + stage * 0.5) * SHRINK[thirst]}
                width={0.9 * CURL[thirst]}
                fill={dried('--habit-leaf-light', thirst)}
              />
            )}
          </g>
        )
      })}
    </>
  )
}

// One iris flower, at the end of its stem and facing along it: three falls
// curving down, three standards standing up, and a gold mark on each fall.
// Thirsty, it loses them.
function IrisFlower({
  at,
  angle,
  size,
  thirst
}: {
  at: Point
  angle: number
  size: number
  thirst: Thirst
}): React.JSX.Element {
  const keep = (i: number): boolean => thirst < 2 || (thirst === 2 ? i !== 1 : i === 0)
  const falls = [-62, 62, 180].filter((_, i) => keep(i))
  const standards = [-24, 24, 0].filter((_, i) => keep(i))
  return (
    <g transform={`translate(${fmt(at.x)} ${fmt(at.y)}) rotate(${fmt(angle + 90)}) scale(${size})`}>
      {falls.map((a) => (
        <g key={a} transform={`rotate(${a + 180})`}>
          <path
            d="M0 0C-2.2 1.5 -1.8 5.6 0 6.4C1.8 5.6 2.2 1.5 0 0Z"
            fill={dried('--habit-iris', thirst, 0.8)}
          />
          <path
            d="M0 0.8L0 3.4"
            stroke={dried('--habit-iris-mark', thirst, 0.6)}
            strokeWidth={0.9}
            strokeLinecap="round"
          />
        </g>
      ))}
      {standards.map((a) => (
        <path
          key={a}
          d="M0 0C-1.5 -1.2 -1.4 -4.6 0 -5.4C1.4 -4.6 1.5 -1.2 0 0Z"
          transform={`rotate(${a})`}
          fill={dried('--habit-iris-light', thirst, 0.8)}
        />
      ))}
    </g>
  )
}

// Iris: a fan of upright sword leaves, then a stem with a bud that opens into a
// flower (two when it's grown). Dry, the leaves fold over and the flowers fade.
export function Iris({ stage, thirst }: PlantProps): React.JSX.Element {
  const leafLength = [8, 12, 16, 18, 19][stage] * SHRINK[thirst]
  const leaves = [
    { start: -104, side: -1 as const, colour: '--habit-leaf' },
    { start: -78, side: 1 as const, colour: '--habit-leaf-light' },
    ...(stage >= 1 ? [{ start: -92, side: -1 as const, colour: '--habit-leaf-light' }] : []),
    ...(stage >= 3 ? [{ start: -118, side: -1 as const, colour: '--habit-leaf' }] : []),
    ...(stage >= 3 ? [{ start: -64, side: 1 as const, colour: '--habit-leaf' }] : [])
  ]
  const heads =
    stage < 2
      ? []
      : [
          { length: [0, 0, 18, 26, 29][stage], start: -86, size: stage === 4 ? 1.1 : 1 },
          ...(stage === 4 ? [{ length: 21, start: -99, size: 0.9 }] : [])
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
              strokeWidth={1.1}
              strokeLinecap="round"
            />
            {stage === 2 ? (
              // A bud: furled purple in a green sheath.
              <g
                transform={`translate(${fmt(tip.at.x)} ${fmt(tip.at.y)}) rotate(${fmt(tip.angle)})`}
              >
                <ellipse cx="2.6" rx="3" ry="1.1" fill={dried('--habit-iris', thirst, 0.8)} />
                <path d="M0 -1L3 -0.4L0 1Z" fill={dried('--habit-leaf', thirst)} />
              </g>
            ) : (
              <IrisFlower at={tip.at} angle={tip.angle} size={head.size} thirst={thirst} />
            )}
          </g>
        )
      })}
      {leaves.map((leaf, i) => {
        // Sword leaves stand straight; they only fold when dry.
        const stem = grow(
          SOIL,
          leafLength * (i === 2 ? 1.1 : 1),
          leaf.start + leaf.side * LEAN[thirst],
          leaf.side * (5 + BEND[thirst] * 0.95)
        )
        return (
          <path key={i} d={ribbon(stem, 2.2 + stage * 0.15, 0)} fill={dried(leaf.colour, thirst)} />
        )
      })}
    </>
  )
}

// A pad of needles on a bonsai: a low cloud of overlapping rounds, lit on top.
function Pad({ at, size, thirst }: { at: Point; size: number; thirst: Thirst }): React.JSX.Element {
  const rounds = [
    { x: -0.55, y: 0.1, r: 0.5 },
    { x: 0.55, y: 0.12, r: 0.48 },
    { x: 0, y: -0.12, r: 0.62 }
  ]
  return (
    <g transform={`translate(${fmt(at.x)} ${fmt(at.y)}) scale(${fmt(size)} ${fmt(size * 0.62)})`}>
      {rounds.map((round, i) => (
        <circle
          key={i}
          cx={round.x}
          cy={round.y}
          r={round.r}
          fill={dried('--habit-leaf', thirst)}
        />
      ))}
      <ellipse cx="-0.1" cy="-0.38" rx="0.62" ry="0.3" fill={dried('--habit-leaf-light', thirst)} />
    </g>
  )
}

// Bonsai: a pine, its trunk twisting as it grows, branches reaching out level,
// each with a pad of needles; moss on the soil once it's settled in. Dry, the
// pads shrink and brown, the branches droop, and pads fall away.
export function Bonsai({ stage, thirst }: PlantProps): React.JSX.Element {
  // The trunk sets off leaning right and turns back left: the classic S.
  const trunk = grow(
    SOIL,
    [6, 11, 15, 18, 20][stage],
    -90 + 22 + LEAN[thirst] * 0.4,
    -44 + BEND[thirst] * 0.15
  )
  const padScale = [1, 0.85, 0.66, 0.48][thirst]
  const branches = [
    { s: 0.45, offset: 70, length: 9 },
    { s: 0.62, offset: -78, length: 8 },
    { s: 0.8, offset: 66, length: 6 },
    { s: 0.35, offset: -70, length: 6 }
  ].slice(0, [0, 1, 2, 3, 4][stage])
  const top = tipOf(trunk)
  const pads = [
    ...branches.map((b) => {
      const stem = branch(trunk, b.s, b.offset, b.length, thirst, 4, 0.55)
      return { stem, at: tipOf(stem).at, size: (6 + stage * 0.9) * padScale }
    }),
    { stem: null, at: top.at, size: [4, 6, 7.5, 8.5, 9.5][stage] * padScale }
  ].filter((_, i, all) => thirst < 3 || i % 2 === 1 || i === all.length - 1)
  return (
    <>
      {stage >= 3 && (
        // Moss.
        <ellipse
          cx={SOIL.x}
          cy={SOIL.y - 0.4}
          rx="10"
          ry="1.6"
          fill={dried('--habit-moss', thirst, 0.8)}
        />
      )}
      <path
        d={ribbon(trunk, 2 + stage * 0.75, 1 + stage * 0.2)}
        fill={dried('--habit-bark', thirst, 0.2)}
      />
      {pads.map(
        (pad, i) =>
          pad.stem && (
            <path
              key={i}
              d={ribbon(pad.stem, 1 + stage * 0.2, 0.5)}
              fill={dried('--habit-bark', thirst, 0.2)}
            />
          )
      )}
      {pads.map((pad, i) => (
        <Pad key={i} at={pad.at} size={pad.size} thirst={thirst} />
      ))}
    </>
  )
}

// A maple leaf from `at`, pointing at `angle`: five pointed lobes on a short stalk.
function MapleLeaf({
  at,
  angle,
  size,
  fill
}: {
  at: Point
  angle: number
  size: number
  fill: string
}): React.JSX.Element {
  const centre = size * 0.55
  const points = Array.from({ length: 10 }, (_, k) => {
    // Lobes every 72°, pointing away from the stalk; notches between them.
    const a = radians(-144 + k * 36)
    const r = k % 2 === 0 ? size * 0.45 : size * 0.17
    return `${fmt(centre + Math.cos(a) * r)} ${fmt(Math.sin(a) * r)}`
  })
  return (
    <g transform={`translate(${fmt(at.x)} ${fmt(at.y)}) rotate(${fmt(angle)})`}>
      <path d={`M0 0L${fmt(centre)} 0`} stroke={fill} strokeWidth={0.4} />
      <path d={`M${points.join('L')}Z`} fill={fill} />
    </g>
  )
}

// Maple: a slender Japanese maple, its leaves turning from green to red as it
// grows. Dry, its leaves hang, brown and fall.
export function Maple({ stage, thirst }: PlantProps): React.JSX.Element {
  const trunk = grow(SOIL, [9, 15, 21, 25, 28][stage], -90 + LEAN[thirst] * 0.7, BEND[thirst] * 0.4)
  const branches = [
    { s: 0.5, offset: 48, length: 10 },
    { s: 0.62, offset: -52, length: 11 },
    { s: 0.78, offset: 38, length: 8 },
    { s: 0.84, offset: -34, length: 8 }
  ]
    .slice(0, [0, 0, 2, 3, 4][stage])
    .map((b) => branch(trunk, b.s, b.offset, b.length, thirst, 8, 0.7))
  const twigs = [trunk, ...branches]
  const colours =
    stage < 2
      ? ['--habit-leaf', '--habit-leaf-light']
      : stage === 2
        ? ['--habit-leaf-light', '--habit-maple-light']
        : ['--habit-maple', '--habit-maple-light']
  // Leaves along each twig's outer half, and on its tip; fewer when dry.
  const leaves = twigs.flatMap((twig, i) =>
    (i === 0 && stage >= 2 ? [0.72, 1] : [0.6, 1])
      .flatMap((s) => (s === 1 ? [0] : [-1, 1]).map((side) => ({ s, side })))
      .filter((_, k) => thirst < 2 || k % 2 === (thirst === 2 ? 0 : 1) || (thirst === 3 && k === 0))
      .map(({ s, side }, k) => {
        const { at, angle } = along(twig, s)
        const leafSide: -1 | 1 = side === 0 ? sideOf(angle) : (side as -1 | 1)
        return {
          key: `${i}-${s}-${side}`,
          at,
          angle: hang(angle + side * 50, leafSide, DROOP[thirst]),
          colour: colours[(i + k) % 2]
        }
      })
  )
  const size = [4, 4.6, 5, 5.4, 5.8][stage] * SHRINK[thirst]
  return (
    <>
      <path d={ribbon(trunk, 1.3 + stage * 0.4, 0.7)} fill={dried('--habit-bark', thirst, 0.3)} />
      {branches.map((twig, i) => (
        <path
          key={i}
          d={line(twig)}
          fill="none"
          stroke={dried('--habit-bark', thirst, 0.3)}
          strokeWidth={0.7}
          strokeLinecap="round"
        />
      ))}
      {leaves.map((leaf) => (
        <MapleLeaf
          key={leaf.key}
          at={leaf.at}
          angle={leaf.angle}
          size={size}
          fill={dried(leaf.colour, thirst, 0.85)}
        />
      ))}
    </>
  )
}
