import type { Plant } from '../plants'
import { SOIL, type Stage, type Thirst } from '../plants/geometry'
import { Leaf } from '../plants/shapes'

// A habit's plant in its pot (the greenhouse). The plant is one of the theme's
// (plants/index.ts), drawn grown with all the care it's had (`stage`) and wilted
// by the times in a row it's been missed (`thirst`). Round it, the pot: the soil
// dries and cracks, and what drops off a thirsty plant lies about. Colours come
// from the theme (--habit-*).

interface HabitPlantProps {
  plant: Plant
  stage: Stage
  thirst: Thirst
  wateredToday: boolean
}

// What's fallen off a thirsty plant: on the soil, and on the ground by the pot.
const FALLEN = [
  { x: 23, y: 50.2, angle: 12, length: 4 },
  { x: 7, y: 70.6, angle: -6, length: 4.5 },
  { x: 37, y: 50.6, angle: 160, length: 3.6 },
  { x: 49, y: 70.8, angle: 190, length: 4 }
]

function HabitPlant({ plant, stage, thirst, wateredToday }: HabitPlantProps): React.JSX.Element {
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

      <plant.Draw stage={stage} thirst={thirst} />

      {FALLEN.slice(0, [0, 0, 1, 4][thirst]).map((leaf, i) => (
        <Leaf
          key={i}
          at={{ x: leaf.x, y: leaf.y }}
          angle={leaf.angle}
          length={leaf.length}
          width={1.3}
          fill={`var(${plant.fallen ?? '--habit-leaf-dead'})`}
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
