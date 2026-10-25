import {
  BEND,
  DROOP,
  CURL,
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
  type Point
} from './geometry'
import { Blossom, Leaf, LeafPair } from './shapes'

// The garden's plants (the default theme's, and Arborist's): sprig, fern, tulip,
// cactus and sunflower. Each grows with all the care it's had and wilts the more
// times in a row it's been missed: stems curl over until they hang past the rim,
// leaves droop and fade to brown, heads hang, leaves and petals drop.

// Sprig: a leafy stem, pairs of leaves up it, flowering at the top.
export function Sprig({ stage, thirst }: PlantProps): React.JSX.Element {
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
export function Fern({ stage, thirst }: PlantProps): React.JSX.Element {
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
export function Tulip({ stage, thirst }: PlantProps): React.JSX.Element {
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
export function Cactus({ stage, thirst }: PlantProps): React.JSX.Element {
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
export function Sunflower({ stage, thirst }: PlantProps): React.JSX.Element {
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
