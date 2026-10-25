// The sets of plants habits grow as. A theme picks its set (--habit-plants in its
// CSS), so each theme can grow plants of its own. Every set has the same number of
// plants, and a habit names one by its place (0, 1, ...), so it grows as that
// set's plant in that place in whichever theme is on (habits.ts: PLANT_SLOTS says
// how many).
import { Cactus, Fern, Sprig, Sunflower, Tulip } from './garden'
import type { PlantProps } from './geometry'
import { Bamboo, Bonsai, Iris, Maple, Sakura } from './japanese'

export interface Plant {
  name: string
  Draw: (props: PlantProps) => React.JSX.Element
  // The colour of what falls off it when it's thirsty (leaves, by default).
  fallen?: string
}

const GARDEN: Plant[] = [
  { name: 'Sprig', Draw: Sprig },
  { name: 'Fern', Draw: Fern },
  { name: 'Tulip', Draw: Tulip },
  { name: 'Cactus', Draw: Cactus },
  { name: 'Sunflower', Draw: Sunflower }
]

const SETS: Record<string, Plant[]> = {
  garden: GARDEN,
  japanese: [
    { name: 'Sakura', Draw: Sakura, fallen: '--habit-blossom' },
    { name: 'Bamboo', Draw: Bamboo },
    { name: 'Iris', Draw: Iris },
    { name: 'Bonsai', Draw: Bonsai },
    { name: 'Maple', Draw: Maple, fallen: '--habit-maple' }
  ]
}

// What grows on the vines trackers climb as (TrackerVine), picked by the theme
// (--tracker-leaves).
export type LeafStyle = 'leaf' | 'ivy' | 'blossom'

export function themeLeaves(): LeafStyle {
  const style = getComputedStyle(document.documentElement)
    .getPropertyValue('--tracker-leaves')
    .trim()
  return style === 'ivy' || style === 'blossom' ? style : 'leaf'
}

// The theme's set of plants, as it is now.
export function themePlants(): Plant[] {
  const id = getComputedStyle(document.documentElement).getPropertyValue('--habit-plants').trim()
  return SETS[id] ?? GARDEN
}
