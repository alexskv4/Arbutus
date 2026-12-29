import { useEffect, useLayoutEffect, useRef, useState } from 'react'

// Tooltips in the theme's colours, for everything in the app with a title. The
// system draws title tips itself, out of reach of CSS, so while one of ours is
// wanted the element's title is moved aside (to data-tip-title) and put back
// after: screen readers still find it there the rest of the time.
//
// They show after resting the mouse or pen on something, straight away when
// moving from one to the next, when Tab reaches it, and for a finger, on a long
// press of a button (which then doesn't count as a tap).

const DELAY = 500
// After a tip goes, the next one within this long shows straight away.
const WARM = 400
const LONG_PRESS = 500
// How long a long press's tip stays after the finger lifts.
const TOUCH_LINGER = 1500
const GAP = 8
const MARGIN = 8

interface Tip {
  text: string
  target: Element
}

// The element with a tip at or round `node`, if any.
function tipped(node: EventTarget | null): Element | null {
  if (!(node instanceof Element)) return null
  return node.closest('[title]:not([title=""]), [data-tip-title]')
}

// Takes the title off (so the system's own tip doesn't show), and gives back
// its text.
function takeTitle(target: Element): string {
  const title = target.getAttribute('title')
  if (title) {
    target.setAttribute('data-tip-title', title)
    target.removeAttribute('title')
    return title
  }
  return target.getAttribute('data-tip-title') ?? ''
}

// Puts the title back, unless the app has given it a new one meanwhile.
function giveBack(target: Element): void {
  const title = target.getAttribute('data-tip-title')
  target.removeAttribute('data-tip-title')
  if (title !== null && !target.hasAttribute('title')) target.setAttribute('title', title)
}

export function Tooltips(): React.JSX.Element | null {
  const [tip, setTip] = useState<Tip | null>(null)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let current: Element | null = null
    let timer = 0
    let hiddenAt = 0
    let pressed: Element | null = null
    let pressTimer = 0
    let pressShown = false
    let tipShown = false

    const clear = (): void => {
      window.clearTimeout(timer)
      if (current) giveBack(current)
      if (current && tipShown) hiddenAt = performance.now()
      current = null
      tipShown = false
      setTip(null)
    }
    const show = (target: Element): void => {
      const text = takeTitle(target)
      if (!text || !target.isConnected) return clear()
      tipShown = true
      setTip({ text, target })
    }
    // Wanted for `target`: shown after the delay, or now if one just went.
    const want = (target: Element, now = false): void => {
      if (target === current) return
      const warm = tipShown || performance.now() - hiddenAt < WARM
      clear()
      current = target
      takeTitle(target)
      if (now || warm) show(target)
      else timer = window.setTimeout(() => show(target), DELAY)
    }

    const onOver = (event: PointerEvent): void => {
      if (event.pointerType === 'touch') return
      const target = tipped(event.target)
      if (target) want(target)
      else if (current) clear()
    }
    const onOut = (event: PointerEvent): void => {
      if (event.pointerType === 'touch' || !current) return
      // Still within it (moving onto a child, say).
      if (event.relatedTarget instanceof Node && current.contains(event.relatedTarget)) return
      clear()
    }
    const onFocus = (event: FocusEvent): void => {
      const target = tipped(event.target)
      if (target && target === event.target && target.matches(':focus-visible')) want(target)
    }
    const onBlur = (event: FocusEvent): void => {
      if (current && current === event.target) clear()
    }

    const cancelPress = (): void => {
      window.clearTimeout(pressTimer)
      pressed = null
    }
    const onDown = (event: PointerEvent): void => {
      // Whatever's pressed, the tip's done with.
      if (!pressShown) clear()
      if (event.pointerType !== 'touch') return
      const target = tipped(event.target)
      if (!target?.matches('button, [role="button"], [role="switch"]')) return
      pressed = target
      pressTimer = window.setTimeout(() => {
        if (!pressed) return
        pressShown = true
        want(pressed, true)
      }, LONG_PRESS)
    }
    const onUp = (event: PointerEvent): void => {
      if (event.pointerType !== 'touch') return
      cancelPress()
      if (!pressShown) return
      // The press showed a tip: it isn't a tap as well.
      const swallow = (click: MouseEvent): void => {
        click.preventDefault()
        click.stopPropagation()
      }
      window.addEventListener('click', swallow, { capture: true, once: true })
      window.setTimeout(() => window.removeEventListener('click', swallow, true), 400)
      window.setTimeout(() => {
        pressShown = false
        clear()
      }, TOUCH_LINGER)
    }
    const onMove = (event: PointerEvent): void => {
      // A finger moving off is a scroll or a drag, not a press.
      if (pressed && event.pointerType === 'touch' && tipped(event.target) !== pressed) {
        cancelPress()
      }
    }
    // A long press on a touch screen also asks for a context menu: not while
    // it's showing a tip.
    const onContextMenu = (event: MouseEvent): void => {
      if (pressShown || pressed) event.preventDefault()
    }
    // Any key: Escape to be rid of it, Tab to move on (the next one's own tip
    // follows), or typing, which it would be in the way of.
    const onKey = (): void => clear()
    const onScroll = (): void => {
      if (!pressShown) clear()
    }
    // A tip whose element has gone (the view changed under it) goes too, and one
    // whose element the app has given a new title (Hide sidebar, now Show
    // sidebar) says the new one.
    const check = window.setInterval(() => {
      if (!current) return
      if (!current.isConnected) return clear()
      if (current.hasAttribute('title')) {
        const text = takeTitle(current)
        if (tipShown) setTip({ text, target: current })
      }
    }, 250)

    document.addEventListener('pointerover', onOver, true)
    document.addEventListener('pointerout', onOut, true)
    document.addEventListener('focusin', onFocus, true)
    document.addEventListener('focusout', onBlur, true)
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('pointerup', onUp, true)
    document.addEventListener('pointercancel', cancelPress, true)
    document.addEventListener('pointermove', onMove, true)
    document.addEventListener('contextmenu', onContextMenu, true)
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('scroll', onScroll, true)
    document.addEventListener('wheel', onScroll, { capture: true, passive: true })
    window.addEventListener('blur', clear)
    return () => {
      clear()
      cancelPress()
      window.clearInterval(check)
      document.removeEventListener('pointerover', onOver, true)
      document.removeEventListener('pointerout', onOut, true)
      document.removeEventListener('focusin', onFocus, true)
      document.removeEventListener('focusout', onBlur, true)
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('pointerup', onUp, true)
      document.removeEventListener('pointercancel', cancelPress, true)
      document.removeEventListener('pointermove', onMove, true)
      document.removeEventListener('contextmenu', onContextMenu, true)
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('scroll', onScroll, true)
      document.removeEventListener('wheel', onScroll, true)
      window.removeEventListener('blur', clear)
    }
  }, [])

  // Below the element, or above it if there's no room below; centred on it, but
  // kept inside the window.
  useLayoutEffect(() => {
    const el = box.current
    if (!tip || !el) return
    const around = tip.target.getBoundingClientRect()
    const size = el.getBoundingClientRect()
    let top = around.bottom + GAP
    if (top + size.height > window.innerHeight - MARGIN) top = around.top - GAP - size.height
    const left = Math.min(
      Math.max(around.left + around.width / 2 - size.width / 2, MARGIN),
      window.innerWidth - MARGIN - size.width
    )
    el.style.transform = `translate(${Math.round(left)}px, ${Math.round(Math.max(top, MARGIN))}px)`
    el.style.visibility = 'visible'
  }, [tip])

  if (!tip) return null
  return (
    <div ref={box} className="tooltip" role="tooltip">
      {tip.text}
    </div>
  )
}
