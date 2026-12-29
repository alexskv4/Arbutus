import { flushSync } from 'react-dom'

// Moving to another month in a calendar (the big one, or the date picker's): the
// month shown slides away and the next slides in after it, from the side you're
// going (1: on, to a later month; -1: back). The old month is a copy laid over the
// new one while it goes, so nothing but transforms and opacity animate.

const DISTANCE = 48
const DURATION = 240

// `along`: other things that change with the month (its name), which slide in after it.
export function slideMonth(
  grid: HTMLElement | null,
  direction: 1 | -1,
  update: () => void,
  along: (HTMLElement | null)[] = []
): void {
  if (!grid || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    update()
    return
  }
  // A copy of the month as it is, where it is in its box (which must be positioned).
  const holder = grid.parentElement
  if (!holder) {
    update()
    return
  }
  const box = holder.getBoundingClientRect()
  const at = grid.getBoundingClientRect()
  const ghost = grid.cloneNode(true) as HTMLElement
  ghost.setAttribute('aria-hidden', 'true')
  ghost.inert = true
  Object.assign(ghost.style, {
    position: 'absolute',
    left: `${at.left - box.left - holder.clientLeft + holder.scrollLeft}px`,
    top: `${at.top - box.top - holder.clientTop + holder.scrollTop}px`,
    width: `${at.width}px`,
    margin: '0',
    pointerEvents: 'none'
  })

  flushSync(update)

  // Laid over the new month, in the same place.
  holder.appendChild(ghost)
  const timing = { duration: DURATION, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' }
  ghost
    .animate(
      [
        { transform: 'none', opacity: 1 },
        { transform: `translateX(${-direction * DISTANCE}px)`, opacity: 0 }
      ],
      timing
    )
    .finished.catch(() => {})
    .finally(() => ghost.remove())
  const arrive = [
    { transform: `translateX(${direction * DISTANCE}px)`, opacity: 0 },
    { transform: 'none', opacity: 1 }
  ]
  grid.animate(arrive, timing)
  for (const element of along) element?.animate(arrive, timing)
}
