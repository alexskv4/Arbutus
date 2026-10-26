import { useId } from 'react'
import { daysBetween, shortDate, type Day } from '../greenhouse/dates'
import type { Better, Entry } from '../greenhouse/trackers'
import type { LeafStyle } from '../plants'
import { fmt } from '../plants/geometry'
import { Blossom, Leaf } from '../plants/shapes'

// A tracker drawn as a vine climbing a trellis (trackers.ts): its stem runs
// through each day's number, so it climbs as the number rises and dips as it
// falls, with a leaf for every day logged and bare stem across the days missed.
// A goal is a line across the trellis with a bud at its end, open in flower once
// it's reached. What grows on the vine is the theme's (--tracker-leaves: leaf,
// ivy or blossom), and so are the colours (--tracker-*).

interface TrackerVineProps {
  entries: Entry[]
  // The days across the trellis, oldest first.
  from: Day
  to: Day
  goal?: number
  better: Better
  reached: boolean
  // A value as shown, with its unit ("72.4 kg", "2h 45m").
  format: (value: number) => string
  leaves: LeafStyle
  width: number
  height: number
  // Numbers up the side and dates along the bottom (the big one, in the details).
  axes?: boolean
}

interface Point {
  x: number
  y: number
}

// A day along the bottom: with its year too when the trellis spans more than one.
function dayLabel(day: Day, from: Day, to: Day): string {
  return from.slice(0, 4) === to.slice(0, 4)
    ? shortDate(day)
    : `${shortDate(day)} ${day.slice(0, 4)}`
}

// A smooth line through `points` (Catmull-Rom, as cubic Béziers).
function smooth(points: Point[]): string {
  if (points.length === 1) return `M${fmt(points[0].x)} ${fmt(points[0].y)}`
  let d = `M${fmt(points[0].x)} ${fmt(points[0].y)}`
  for (let i = 0; i < points.length - 1; i++) {
    const [p0, p1, p2, p3] = [
      points[i - 1] ?? points[i],
      points[i],
      points[i + 1],
      points[i + 2] ?? points[i + 1]
    ]
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 }
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 }
    d += `C${fmt(c1.x)} ${fmt(c1.y)} ${fmt(c2.x)} ${fmt(c2.y)} ${fmt(p2.x)} ${fmt(p2.y)}`
  }
  return d
}

// An ivy leaf from `at`, pointing at `angle`: three pointed lobes.
function IvyLeaf({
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
  const s = size
  return (
    <path
      d={`M0 0L${fmt(s * 0.35)} ${fmt(-s * 0.42)}L${fmt(s * 0.55)} ${fmt(-s * 0.18)}L${fmt(s)} 0L${fmt(s * 0.55)} ${fmt(s * 0.18)}L${fmt(s * 0.35)} ${fmt(s * 0.42)}Z`}
      transform={`translate(${fmt(at.x)} ${fmt(at.y)}) rotate(${fmt(angle)})`}
      fill={fill}
      strokeLinejoin="round"
      stroke={fill}
      strokeWidth={s * 0.12}
    />
  )
}

function TrackerVine(props: TrackerVineProps): React.JSX.Element {
  const {
    entries,
    from,
    to,
    goal,
    better,
    reached,
    format,
    leaves,
    width,
    height,
    axes = false
  } = props
  const clip = useId()
  const pad = {
    left: axes ? 44 : 6,
    right: goal !== undefined ? 16 : 8,
    top: 12,
    bottom: axes ? 24 : 6
  }
  const plot = { width: width - pad.left - pad.right, height: height - pad.top - pad.bottom }
  const span = Math.max(1, daysBetween(from, to))
  const values = [...entries.map((entry) => entry.value), ...(goal !== undefined ? [goal] : [])]
  let low = Math.min(...values)
  let high = Math.max(...values)
  if (!Number.isFinite(low)) [low, high] = [0, 1]
  if (high === low) [low, high] = [low - 1, high + 1]
  const margin = (high - low) * 0.12
  ;[low, high] = [low - margin, high + margin]
  const x = (day: Day): number => pad.left + (daysBetween(from, day) / span) * plot.width
  const y = (value: number): number => pad.top + ((high - value) / (high - low)) * plot.height
  const points = entries.map((entry) => ({ x: x(entry.day), y: y(entry.value) }))
  const ground = pad.top + plot.height
  // The vine comes up out of the ground at its first day.
  const stem = points.length > 0 ? [{ x: points[0].x, y: ground }, ...points] : []
  const leafSize = axes ? 9 : 6.5
  // Packed close (a year on a small trellis), leaves on only every so many days.
  const spacing =
    points.length > 1 ? (points.at(-1)!.x - points[0].x) / (points.length - 1) : leafSize
  const every = Math.max(1, Math.ceil((leafSize * 0.75) / Math.max(spacing, 0.01)))
  const tip = points.at(-1)

  return (
    <svg
      className={`tracker-vine${axes ? ' big' : ''}`}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={
        entries.length === 0
          ? 'Nothing logged yet'
          : `From ${format(entries[0].value)} to ${format(entries.at(-1)!.value)}`
      }
    >
      <defs>
        <clipPath id={clip}>
          <rect x={pad.left} y={pad.top} width={plot.width} height={plot.height} />
        </clipPath>
      </defs>
      {/* The trellis: slats crossing on the diagonal. */}
      <g className="tracker-trellis" clipPath={`url(#${clip})`}>
        {Array.from({ length: Math.ceil((plot.width + plot.height) / 16) + 1 }, (_, i) => {
          const offset = pad.left - plot.height + i * 16
          return (
            <g key={i}>
              <line x1={offset} y1={ground} x2={offset + plot.height} y2={pad.top} />
              <line x1={offset} y1={pad.top} x2={offset + plot.height} y2={ground} />
            </g>
          )
        })}
      </g>
      {axes && (
        <g className="tracker-axes">
          {[high - margin, low + margin]
            // The goal's own label wins where they'd overlap.
            .filter((value) => goal === undefined || Math.abs(y(value) - y(goal)) >= 13)
            .map((value, i) => (
              <text
                key={i}
                x={pad.left - 6}
                y={y(value)}
                textAnchor="end"
                dominantBaseline="middle"
              >
                {format(value)}
              </text>
            ))}
          <text x={pad.left} y={height - 6}>
            {dayLabel(from, from, to)}
          </text>
          <text x={pad.left + plot.width} y={height - 6} textAnchor="end">
            {dayLabel(to, from, to)}
          </text>
        </g>
      )}
      {goal !== undefined && (
        <g className="tracker-goal">
          <line x1={pad.left} y1={y(goal)} x2={pad.left + plot.width} y2={y(goal)} />
          {axes && (
            <text x={pad.left - 6} y={y(goal)} textAnchor="end" dominantBaseline="middle">
              {format(goal)}
            </text>
          )}
        </g>
      )}
      {stem.length > 1 && <path className="tracker-stem" d={smooth(stem)} />}
      {points.map((point, i) => {
        if (i % every !== 0 && i !== points.length - 1) return null
        const angle = i % 2 ? -130 : -50
        const colour = i % 2 ? 'var(--tracker-leaf)' : 'var(--tracker-leaf-light)'
        if (leaves === 'blossom') {
          return (
            <Blossom
              key={i}
              at={point}
              size={leafSize * 0.2}
              thirst={0}
              petal={i % 2 ? '--tracker-flower' : '--tracker-flower-light'}
              centre="--tracker-flower-centre"
            />
          )
        }
        if (leaves === 'ivy') {
          return <IvyLeaf key={i} at={point} angle={angle} size={leafSize} fill={colour} />
        }
        return (
          <Leaf
            key={i}
            at={point}
            angle={angle}
            length={leafSize}
            width={leafSize * 0.38}
            fill={colour}
          />
        )
      })}
      {tip && (
        // A tendril curling on, where it'll grow next.
        <path
          className="tracker-stem tendril"
          d={`M${fmt(tip.x)} ${fmt(tip.y)}q${fmt(leafSize * 0.5)} ${fmt(-leafSize * 0.6)} ${fmt(leafSize * 0.8)} ${fmt(-leafSize * 0.1)}q${fmt(leafSize * 0.15)} ${fmt(leafSize * 0.35)} ${fmt(-leafSize * 0.2)} ${fmt(leafSize * 0.25)}`}
        />
      )}
      {goal !== undefined && (
        <g transform={`translate(${fmt(pad.left + plot.width + 7)} ${fmt(y(goal))})`}>
          {reached ? (
            <Blossom
              at={{ x: 0, y: 0 }}
              size={axes ? 2.6 : 2}
              thirst={0}
              petal="--tracker-flower"
              centre="--tracker-flower-centre"
            />
          ) : (
            // A bud, still closed: it opens when the goal's reached.
            <g transform={`scale(${axes ? 1.3 : 1})`}>
              <path d="M-4 0Q-2 -1.5 0 0Q-2 1.5 -4 0Z" fill="var(--tracker-leaf)" />
              <ellipse cx="1.6" rx="2.6" ry="1.9" fill="var(--tracker-flower)" />
            </g>
          )}
          <title>
            {`Goal: ${format(goal)}${reached ? ' (reached)' : ''}, ${better === 'up' ? 'higher' : 'lower'} is better`}
          </title>
        </g>
      )}
      {axes &&
        entries.map((entry, i) => (
          // What each day was, on hover.
          <circle key={entry.day} className="tracker-point" cx={points[i].x} cy={points[i].y} r={6}>
            <title>{`${shortDate(entry.day)}: ${format(entry.value)}`}</title>
          </circle>
        ))}
    </svg>
  )
}

export default TrackerVine
