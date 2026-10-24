import { useLayoutEffect, useRef, type RefObject } from 'react'

// Lets the [data-flip] elements inside `root` glide from where they were to where
// they are after a render, rather than jump; one that's new fades in. Each is known
// by its data-flip key, so it glides even when it's moved to another list (and
// React has made a new element for it).
//
// Positions are layout positions (offsets, which transforms don't change), so a
// render in the middle of a glide doesn't mistake where things are.
const GLIDE = { duration: 380, easing: 'cubic-bezier(0.2, 0, 0, 1)' }
const FADE = { duration: 260, easing: 'ease-out' }

function offsetIn(element: HTMLElement, root: HTMLElement): { x: number; y: number } {
  let x = 0
  let y = 0
  for (let node: HTMLElement | null = element; node && node !== root;) {
    x += node.offsetLeft
    y += node.offsetTop
    node = node.offsetParent as HTMLElement | null
  }
  return { x, y }
}

export function useFlip(root: RefObject<HTMLElement | null>): void {
  const last = useRef<Map<string, { x: number; y: number }> | null>(null)
  useLayoutEffect(() => {
    const container = root.current
    if (!container) return
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const before = last.current
    const now = new Map<string, { x: number; y: number }>()
    for (const element of container.querySelectorAll<HTMLElement>('[data-flip]')) {
      const key = element.dataset.flip ?? ''
      const at = offsetIn(element, container)
      now.set(key, at)
      // The first time there's anything to show, it just appears.
      if (still || !before || before.size === 0) continue
      const was = before.get(key)
      if (!was) {
        element.animate([{ opacity: 0 }, { opacity: 1 }], FADE)
        continue
      }
      const dx = was.x - at.x
      const dy = was.y - at.y
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue
      element.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], GLIDE)
    }
    last.current = now
  })
}
