// The shapes plants are drawn with: leaves that droop, flowers that drop their
// petals, in the theme's colours (--habit-*).
import {
  CURL,
  DROOP,
  SHRINK,
  along,
  dried,
  fmt,
  hang,
  radians,
  type Point,
  type Stem,
  type Thirst
} from './geometry'

interface LeafProps {
  at: Point
  angle: number
  length: number
  width: number
  fill: string
}

// A leaf from `at`, pointing at `angle`.
export function Leaf({ at, angle, length, width, fill }: LeafProps): React.JSX.Element {
  return (
    <path
      d={`M0 0Q${fmt(length * 0.45)} ${fmt(-width)} ${fmt(length)} 0Q${fmt(length * 0.45)} ${fmt(width)} 0 0Z`}
      transform={`translate(${fmt(at.x)} ${fmt(at.y)}) rotate(${fmt(angle)})`}
      fill={fill}
    />
  )
}

// A pair of leaves on a stem, `s` of the way up, drooping with thirst.
export function LeafPair(props: {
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
export function Blossom(props: {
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
