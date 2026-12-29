import { flushSync } from 'react-dom'

// When the free camera dives into a plot (or climbs back out), the next view starts
// with its camera set so that `selector`, measured in the new view, lands exactly on
// `rect`, where the same content was on screen a moment ago.
export interface Handoff {
  selector: string
  rect: DOMRect
}

let pendingHandoff: Handoff | null = null

export function handOff(handoff: Handoff | null): void {
  pendingHandoff = handoff
}

export function takeHandoff(): Handoff | null {
  const handoff = pendingHandoff
  pendingHandoff = null
  return handoff
}

// The transitions below still playing. Another view transition started meanwhile
// would cut them short.
const playing = new Set<Promise<void>>()

function track(transition: ViewTransition): void {
  const done = transition.finished.catch(() => {}).finally(() => playing.delete(done))
  playing.add(done)
}

// Resolves once every zoom and cross-fade started so far has finished.
export async function still(): Promise<void> {
  await Promise.all([...playing])
}

// Swaps one view for another with a quick cross-fade. Used with a handoff, the two
// views are lined up, so only what they don't share (the neighbours) fades.
export function crossfade(update: () => void): void {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    update()
    return
  }
  document.documentElement.classList.add('crossfading')
  const transition = document.startViewTransition(() => flushSync(update))
  track(transition)
  // A transition can be skipped (say, the window is hidden); the update still happens.
  transition.ready.catch(() => {})
  transition.finished.finally(() => document.documentElement.classList.remove('crossfading'))
}

const NAME = 'garden-zoom'

// A camera move over the outer view: scale around the garden area's top-left
// corner by `scale`, then shift by (x, y).
interface Camera {
  scale: number
  x: number
  y: number
}

// Where the plot sits in the outer view.
interface PlotInOuterView {
  plot: DOMRect
  // The first thing growing in the plot: its seeds, or its first sub-plot.
  firstChild?: DOMRect
}

// True if `path` is somewhere below `folder`. '' is the garden root.
function isBelow(path: string, folder: string): boolean {
  return folder === '' ? path !== '' : path.startsWith(folder + '/')
}

function gardenArea(): HTMLElement | null {
  return document.querySelector('.content-body')
}

function measureOuter(plotPath: string): PlotInOuterView | null {
  const plot = document.querySelector(`.plot[data-path="${CSS.escape(plotPath)}"]`)
  if (!plot) return null
  return {
    plot: plot.getBoundingClientRect(),
    firstChild: plot.querySelector(':scope > .bed > *')?.getBoundingClientRect()
  }
}

// In the inner view the plot's contents are the garden itself, so its first
// child is the same seeds or sub-plot as the outer view's firstChild.
function measureInner(): DOMRect | undefined {
  return document.querySelector('.garden > .bed > *')?.getBoundingClientRect()
}

// The camera move that carries the plot's contents from where they are drawn in
// the outer view to exactly where they sit in the inner view, so nothing jumps.
function cameraFor(area: DOMRect, outer: PlotInOuterView, inner?: DOMRect): Camera {
  if (outer.firstChild && inner) {
    const scale = inner.width / outer.firstChild.width
    return {
      scale,
      x: inner.left - area.left - scale * (outer.firstChild.left - area.left),
      y: inner.top - area.top - scale * (outer.firstChild.top - area.top)
    }
  }

  // An empty plot has nothing to line up, so just centre it and fill the area.
  const { plot } = outer
  const scale = Math.min(area.width / plot.width, area.height / plot.height)
  return {
    scale,
    x: area.width / 2 - scale * (plot.left - area.left + plot.width / 2),
    y: area.height / 2 - scale * (plot.top - area.top + plot.height / 2)
  }
}

// The outer view, moved by the camera.
const zoomedIn = ({ scale, x, y }: Camera): string => `translate(${x}px, ${y}px) scale(${scale})`

// The inner view, moved by the inverse, so it stays lined up with the outer view.
const shrunkInto = ({ scale, x, y }: Camera): string =>
  `translate(${-x / scale}px, ${-y / scale}px) scale(${1 / scale})`

function timing(): KeyframeAnimationOptions {
  const style = getComputedStyle(document.documentElement)
  return {
    duration: parseFloat(style.getPropertyValue('--zoom-duration')) || 500,
    easing: style.getPropertyValue('--zoom-easing').trim() || 'ease-in-out',
    fill: 'both'
  }
}

// Animations on a transition's snapshots hold their last frame until the transition
// ends; then they're cancelled, so they don't linger on the page afterwards.
function animator(
  transition: ViewTransition
): (which: 'old' | 'new', keyframes: Keyframe[]) => void {
  const running: Animation[] = []
  transition.finished.finally(() => running.forEach((animation) => animation.cancel()))
  return (which, keyframes) => {
    running.push(
      document.documentElement.animate(keyframes, {
        ...timing(),
        pseudoElement: `::view-transition-${which}(${NAME})`
      })
    )
  }
}

// Moves between two folders in the garden view like a camera. Zooming in, the
// garden scales up around the plot until its contents are the size and place they
// will be in the plot's own view, while the neighbours fade away. Zooming out plays
// the same move backwards. A move sideways, to a plot that's neither inside nor
// around this one (say, to the greenhouse), cross-fades. Reduced motion just runs
// `update`.
export function zoomBetween(from: string, to: string, update: () => void): void {
  const zoomingIn = isBelow(to, from)
  const area = gardenArea()
  if (from !== to && !zoomingIn && !isBelow(from, to)) {
    crossfade(update)
    return
  }
  if (
    !document.startViewTransition ||
    !area ||
    matchMedia('(prefers-reduced-motion: reduce)').matches ||
    from === to
  ) {
    update()
    return
  }

  // The deeper folder is the plot we move onto or away from. The outer view is
  // the one before the update when zooming in, and after it when zooming out.
  const plot = zoomingIn ? to : from
  let outer = zoomingIn ? measureOuter(plot) : null
  let inner = zoomingIn ? undefined : measureInner()

  area.style.setProperty('view-transition-name', NAME)
  const transition = document.startViewTransition(() => {
    flushSync(update)
    if (zoomingIn) inner = measureInner()
    else outer = measureOuter(plot)
  })
  track(transition)

  const play = animator(transition)
  transition.ready.then(() => {
    // No plot to move onto: the folder isn't in the garden yet (the calendar's,
    // say, before its first event). Zoom into the middle instead, as a seed opens,
    // rather than leaving both views showing at once until the transition ends.
    if (!outer) {
      const box = area.getBoundingClientRect()
      const middle = { x: box.width / 2, y: box.height / 2 }
      if (zoomingIn) {
        play('old', [
          { transform: 'none', opacity: 1 },
          { transform: scaleAround(middle, PLOTLESS_ZOOM), opacity: 0 }
        ])
        play('new', [
          { transform: scaleAround(middle, OPEN_FROM), opacity: 0 },
          { opacity: 0, offset: 0.2 },
          { transform: 'none', opacity: 1 }
        ])
      } else {
        play('old', [
          { transform: 'none', opacity: 1 },
          { opacity: 0, offset: 0.6 },
          { transform: scaleAround(middle, OPEN_FROM), opacity: 0 }
        ])
        play('new', [
          { transform: scaleAround(middle, PLOTLESS_ZOOM), opacity: 0 },
          { opacity: 1, offset: 0.5 },
          { transform: 'none', opacity: 1 }
        ])
      }
      return
    }
    const camera = cameraFor(area.getBoundingClientRect(), outer, inner)
    // Both views move together, lined up. Fading one into the other only changes
    // what isn't shared: the neighbours, and the plot's own outline and label.
    if (zoomingIn) {
      play('old', [
        { transform: 'none', opacity: 1 },
        { opacity: 1, offset: 0.3 },
        { transform: zoomedIn(camera), opacity: 0 }
      ])
      play('new', [
        { transform: shrunkInto(camera), opacity: 0 },
        { opacity: 0, offset: 0.3 },
        { transform: 'none', opacity: 1 }
      ])
    } else {
      play('old', [
        { transform: 'none', opacity: 1 },
        { opacity: 0, offset: 0.7 },
        { transform: shrunkInto(camera), opacity: 0 }
      ])
      play('new', [
        { transform: zoomedIn(camera), opacity: 0 },
        { opacity: 1, offset: 0.7 },
        { transform: 'none', opacity: 1 }
      ])
    }
  })
  // Skipped (say, the window is hidden): the update still happens, just without animating.
  transition.ready.catch(() => {})
  transition.finished.finally(() => area.style.removeProperty('view-transition-name'))
}

// How far the garden grows as you zoom into a seed, and how small a tree or board
// starts as it opens out of it.
const SEED_ZOOM = 4
const OPEN_FROM = 0.6
// How far the garden grows zooming into a folder that has no plot in it yet.
const PLOTLESS_ZOOM = 2

interface Point {
  x: number
  y: number
}

// Scales by `scale` around point `at` (in garden-area pixels).
const scaleAround = (at: Point, scale: number): string =>
  `translate(${at.x * (1 - scale)}px, ${at.y * (1 - scale)}px) scale(${scale})`

// The middle of a seed's dot in the garden view, if it's on screen.
function seedPoint(seedPath: string): Point | null {
  const area = gardenArea()?.getBoundingClientRect()
  const seed = document.querySelector(`.seed[data-path="${CSS.escape(seedPath)}"]`)
  if (!area || !seed) return null
  const dot = seed.getBoundingClientRect()
  return { x: dot.left + dot.width / 2 - area.left, y: dot.top + dot.height / 2 - area.top }
}

// Opening a tree or board from the garden ('in'), or going from one back to the
// garden ('out'). In: the garden zooms into the seed's dot while the tree or board
// grows out of it. Out: the reverse. Without the dot on screen, around the middle.
export function zoomSeed(direction: 'in' | 'out', seedPath: string, update: () => void): void {
  const area = gardenArea()
  if (
    !document.startViewTransition ||
    !area ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    update()
    return
  }

  // The dot is in the garden view: before the update going in, after it coming out.
  let point = direction === 'in' ? seedPoint(seedPath) : null
  area.style.setProperty('view-transition-name', NAME)
  const transition = document.startViewTransition(() => {
    flushSync(update)
    if (direction === 'out') point = seedPoint(seedPath)
  })
  track(transition)

  const play = animator(transition)
  transition.ready
    .then(() => {
      const box = area.getBoundingClientRect()
      const at = point ?? { x: box.width / 2, y: box.height / 2 }
      if (direction === 'in') {
        play('old', [
          { transform: 'none', opacity: 1 },
          { transform: scaleAround(at, SEED_ZOOM), opacity: 0 }
        ])
        play('new', [
          { transform: scaleAround(at, OPEN_FROM), opacity: 0 },
          { opacity: 0, offset: 0.2 },
          { transform: 'none', opacity: 1 }
        ])
      } else {
        play('old', [
          { transform: 'none', opacity: 1 },
          { opacity: 0, offset: 0.6 },
          { transform: scaleAround(at, OPEN_FROM), opacity: 0 }
        ])
        play('new', [
          { transform: scaleAround(at, SEED_ZOOM), opacity: 0 },
          { opacity: 1, offset: 0.5 },
          { transform: 'none', opacity: 1 }
        ])
      }
    })
    // Skipped (say, the window is hidden): the update still happens, just without animating.
    .catch(() => {})
  transition.finished.finally(() => area.style.removeProperty('view-transition-name'))
}
