import garden from './assets/welcome/garden.jpg'
import notes from './assets/welcome/notes.jpg'
import boards from './assets/welcome/boards.jpg'
import handwriting from './assets/welcome/handwriting.jpg'
import greenhouse from './assets/welcome/greenhouse.jpg'
import focus from './assets/welcome/focus.jpg'

// The cards the guide shows (components/Guide.tsx): the welcome on first launch,
// and what's new after an update. (The welcome's pictures are crops of the
// README's screenshots, docs/screenshots.)

export interface GuideCard {
  title: string
  text: string
  // A picture above the words, if any.
  image?: string
  // Tall pictures sit whole in the frame; wide ones fill it.
  tall?: boolean
}

export const WELCOME: GuideCard[] = [
  {
    title: 'Your garden',
    text: 'Choose any folder as your garden. Folders are drawn as fenced beds, and notes are plants that grow as you write. Zoom in to step inside a folder, zoom out to climb back up, and use + to add something new.',
    image: garden
  },
  {
    title: 'Notes',
    text: 'Type / for headings, lists, to-dos, tables, maths and more. Type [[ to link to another note, and paste images straight in. It’s all plain Markdown.',
    image: notes
  },
  {
    title: 'Boards',
    text: 'Lay out cards and images anywhere on an open canvas. Double-click to add a card, and select a few to group them or tidy them into a grid.',
    image: boards
  },
  {
    title: 'Handwriting',
    text: 'Write with a pen or your finger. Hold the pen’s side button for straight lines, flip it over to erase, and use Select to lasso strokes and move them.',
    image: handwriting
  },
  {
    title: 'The Greenhouse',
    text: 'Habits grow into plants as you keep them, trackers climb a trellis, and every to-do with a date, from every note, is gathered in one place.',
    image: greenhouse
  },
  {
    title: 'Focus timer',
    text: 'The tomato in the top bar is a focus timer. Tag each session with what you’re working on, and see where your time went.',
    image: focus,
    tall: true
  }
]

// What's new in each version, newest first. After an update, the cards of every
// version newer than the one last opened are shown once (App.tsx), and all of
// them can be read again in Settings > Updates.
//
// To add a release: bump "version" in package.json, and add it here at the top,
// with a card or two for what's new. A picture can be imported like the ones
// above (put it in assets/welcome/).
export interface Release {
  version: string
  // When it came out, as you'd like it shown ("January 2027"); optional.
  date?: string
  cards: GuideCard[]
}

export const RELEASES: Release[] = [
  {
    version: '1.0.0',
    cards: [
      {
        title: 'The first release',
        text: 'Notes, boards and handwriting in a garden you can walk through, a greenhouse for habits and to-dos, and a focus timer. Press F1 any time for the welcome guide.',
        image: garden
      }
    ]
  }
]

// This version of Arbutus (package.json, put in by the build: electron.vite.config.ts).
export const VERSION: string = __APP_VERSION__

// Compares two versions like "1.10.2": negative if a is older than b.
export function compareVersions(a: string, b: string): number {
  const parts = (version: string): number[] =>
    version.split('.').map((part) => parseInt(part, 10) || 0)
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const difference = (x[i] ?? 0) - (y[i] ?? 0)
    if (difference) return difference
  }
  return 0
}

// The releases after `seen`, up to this version, newest first.
export function releasesSince(seen: string): Release[] {
  return RELEASES.filter(
    (release) =>
      compareVersions(release.version, seen) > 0 && compareVersions(release.version, VERSION) <= 0
  )
}
