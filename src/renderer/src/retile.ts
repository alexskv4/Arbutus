import { flushSync } from 'react-dom'

// A view-transition name for a plot or seed, stable across renders. Paths can hold
// any character, so hash them into a plain identifier.
function nameFor(path: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < path.length; i++) {
    hash ^= path.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return `garden-${(hash >>> 0).toString(36)}`
}

function nameAll(named: boolean): void {
  for (const element of document.querySelectorAll<HTMLElement>('.garden .plot, .garden .seed')) {
    if (named) {
      element.style.setProperty('view-transition-name', nameFor(element.dataset.path ?? ''))
      element.style.setProperty('view-transition-class', element.classList[0])
    } else {
      element.style.removeProperty('view-transition-name')
      element.style.removeProperty('view-transition-class')
    }
  }
}

// Changes the garden while every plot and seed glides from where it was to where
// it ends up, so the garden visibly re-tiles; anything new fades in. The names
// only exist during the transition, so they never get in the way of the zoom.
export function retile(update: () => void): void {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    update()
    return
  }

  nameAll(true)
  // Only the garden moves; the rest of the page (like the sidebar) switches instantly.
  document.documentElement.classList.add('retiling')
  const transition = document.startViewTransition(() => {
    flushSync(update)
    nameAll(true)
  })
  // Skipped (say, the window is hidden): the update still happens, just without animating.
  transition.ready.catch(() => {})
  transition.finished.finally(() => {
    nameAll(false)
    document.documentElement.classList.remove('retiling')
  })
}
