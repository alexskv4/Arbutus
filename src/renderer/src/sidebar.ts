import { flushSync } from 'react-dom'

// Opens or closes the sidebar with a slide. The page beside it is laid out once, at
// its new width, and slides along with the sidebar. (Animating the sidebar's width
// instead re-laid-out the garden, a note or a board on every frame, which stuttered.)
//
// Only the nav bar really resizes as it goes, so its right end (the buttons there,
// and its bottom line) stays against the window's edge. It's a row of buttons: cheap
// to lay out each frame.
//
// Every frame sets all three itself, as plain styles. Browser animations would put
// the slides on the compositor and the nav bar's width on the main thread, a frame
// or so apart on screen, and the buttons at the right end jittered.

interface Slide {
  sidebar: HTMLElement
  content: HTMLElement
  navbar: HTMLElement | null
  frame: number
}

let running: Slide | null = null

// Back to the stylesheet's own: no slide under way.
function end(slide: Slide): void {
  cancelAnimationFrame(slide.frame)
  slide.sidebar.classList.remove('leaving')
  slide.sidebar.style.removeProperty('transform')
  slide.content.style.removeProperty('transform')
  slide.navbar?.style.removeProperty('width')
  if (running === slide) running = null
}

// cubic-bezier(x1, y1, x2, y2) as a function of time (0 to 1), for the theme's easing.
function bezier(css: string): (t: number) => number {
  const numbers = css.match(/-?[\d.]+/g)?.map(Number)
  if (!css.startsWith('cubic-bezier') || numbers?.length !== 4) return (t) => t
  const [x1, y1, x2, y2] = numbers
  const curve = (a: number, b: number, s: number): number =>
    3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3
  return (t) => {
    // Find s where the curve's x is t, by halving (x only grows along s).
    let low = 0
    let high = 1
    for (let i = 0; i < 24; i++) {
      const mid = (low + high) / 2
      if (curve(x1, x2, mid) < t) low = mid
      else high = mid
    }
    return curve(y1, y2, (low + high) / 2)
  }
}

export function slideSidebar(
  sidebar: HTMLElement | null,
  content: HTMLElement | null,
  update: () => void
): void {
  // Toggled again mid-slide: the last slide stops where it was going, and this one
  // starts from there.
  if (running) end(running)

  const wasOpen = sidebar ? !sidebar.classList.contains('closed') : false
  const navbar = content?.querySelector<HTMLElement>('.navbar') ?? null
  const leftBefore = content?.getBoundingClientRect().left ?? 0
  flushSync(update)
  if (!sidebar || !content) return
  const open = !sidebar.classList.contains('closed')
  if (open === wasOpen || matchMedia('(prefers-reduced-motion: reduce)').matches) return

  const style = getComputedStyle(sidebar)
  const duration = parseFloat(style.getPropertyValue('--sidebar-duration')) || 220
  const ease = bezier(style.getPropertyValue('--zoom-easing').trim())
  const width = sidebar.firstElementChild?.getBoundingClientRect().width ?? 0
  const shift = leftBefore - content.getBoundingClientRect().left
  const navAfter = navbar?.offsetWidth ?? 0

  const slide: Slide = { sidebar, content, navbar, frame: 0 }
  running = slide
  // Closing, the sidebar has no room left in the layout: it lies over the page's
  // edge (.leaving) while it slides away.
  if (!open) sidebar.classList.add('leaving')
  const start = performance.now()
  // On whole screen pixels, so what stays put draws exactly alike every frame rather
  // than shimmering at in-between positions.
  const pixel = (x: number): number => Math.round(x * devicePixelRatio) / devicePixelRatio
  const show = (progress: number): void => {
    const sidebarAt = pixel(open ? -width * (1 - progress) : -width * progress)
    const contentAt = pixel(shift * (1 - progress))
    sidebar.style.transform = `translateX(${sidebarAt}px)`
    content.style.transform = `translateX(${contentAt}px)`
    // Whatever the page's slid by, the nav bar's that much shorter or longer.
    navbar?.style.setProperty('width', `${navAfter - contentAt}px`)
  }
  const step = (now: number): void => {
    const t = (now - start) / duration
    if (t >= 1) return end(slide)
    show(ease(Math.max(0, t)))
    slide.frame = requestAnimationFrame(step)
  }
  // The first frame drawn already shows the slide's start.
  show(0)
  slide.frame = requestAnimationFrame(step)
}
