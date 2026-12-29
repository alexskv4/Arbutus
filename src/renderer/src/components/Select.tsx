import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

// A drop-down list in the theme's colours: a button showing the choice, which opens
// a list of the others (the browser's own <select> opens a list drawn by Windows,
// which can't be themed). Big enough rows to tap. From the keyboard: Enter, Space
// or the arrows open it; the arrows, Home, End, Page Up and Down and typing the
// start of a name move through it; Enter picks; Escape or Tab closes it.

export interface SelectOption<T extends string> {
  value: T
  label: string
}

interface SelectProps<T extends string> {
  value: T
  options: SelectOption<T>[]
  onChange: (value: T) => void
  // Its name for screen readers, unless a <label> names it (by `id`).
  label?: string
  id?: string
  className?: string
  disabled?: boolean
}

// The gap between the button and the list, and between the list and the window's
// edges; and the tallest the list gets.
const GAP = 4
const EDGE = 12
const TALLEST = 320
// How long typed letters count as one name.
const TYPING = 600

function Select<T extends string>(props: SelectProps<T>): React.JSX.Element {
  const { value, options, onChange, label, id, className, disabled } = props
  const listId = useId()
  const [open, setOpen] = useState(false)
  // The row the keyboard's on.
  const [active, setActive] = useState(0)
  const [place, setPlace] = useState<React.CSSProperties | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const typed = useRef({ text: '', at: 0 })

  const chosen = Math.max(
    0,
    options.findIndex((option) => option.value === value)
  )

  const show = (): void => {
    if (disabled) return
    setActive(chosen)
    setPlace(null)
    setOpen(true)
  }
  const close = (refocus: boolean): void => {
    setOpen(false)
    if (refocus) button.current?.focus()
  }
  const pick = (index: number): void => {
    const option = options[index]
    if (option && option.value !== value) onChange(option.value)
    close(true)
  }

  // Under the button, or over it if there's more room there; never off the window.
  useLayoutEffect(() => {
    if (!open || !button.current || !list.current) return
    const anchor = button.current.getBoundingClientRect()
    const below = window.innerHeight - EDGE - (anchor.bottom + GAP)
    const above = anchor.top - GAP - EDGE
    const wanted = Math.min(TALLEST, list.current.scrollHeight)
    const down = below >= wanted || below >= above
    const height = Math.min(wanted, down ? below : above)
    const width = Math.max(anchor.width, list.current.offsetWidth)
    setPlace({
      left: Math.max(EDGE, Math.min(anchor.left, window.innerWidth - EDGE - width)),
      top: down ? anchor.bottom + GAP : anchor.top - GAP - height,
      minWidth: anchor.width,
      maxHeight: height
    })
  }, [open])

  // Once placed: the keyboard's in the list, and the choice is in view.
  useEffect(() => {
    if (!open || !place) return
    list.current?.focus()
    list.current?.children[chosen]?.scrollIntoView({ block: 'center' })
  }, [open, place, chosen])

  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  // A press anywhere else closes it; so does the page scrolling or the window
  // changing size, which would leave it hanging away from its button.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node
      if (!list.current?.contains(target) && !button.current?.contains(target)) close(false)
    }
    const onScroll = (event: Event): void => {
      if (!list.current?.contains(event.target as Node)) close(false)
    }
    const onResize = (): void => close(false)
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    window.addEventListener('blur', onResize)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('blur', onResize)
    }
  }, [open])

  // The next row whose name starts with what's been typed.
  const typeTo = (letter: string, now: number): void => {
    const text = (now - typed.current.at < TYPING ? typed.current.text : '') + letter.toLowerCase()
    typed.current = { text, at: now }
    const from = text.length === 1 ? active + 1 : active
    for (let i = 0; i < options.length; i++) {
      const index = (from + i) % options.length
      if (options[index].label.toLowerCase().startsWith(text)) {
        setActive(index)
        return
      }
    }
  }

  const onListKeyDown = (event: React.KeyboardEvent): void => {
    const last = options.length - 1
    const page = Math.max(1, Math.floor((list.current?.clientHeight ?? 0) / 36) - 1)
    const moves: Record<string, () => number> = {
      ArrowDown: () => Math.min(last, active + 1),
      ArrowUp: () => Math.max(0, active - 1),
      Home: () => 0,
      End: () => last,
      PageDown: () => Math.min(last, active + page),
      PageUp: () => Math.max(0, active - page)
    }
    if (moves[event.key]) {
      event.preventDefault()
      setActive(moves[event.key]())
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      pick(active)
    } else if (event.key === 'Escape') {
      // Only the list: not the dialog it's in.
      event.preventDefault()
      event.stopPropagation()
      close(true)
    } else if (event.key === 'Tab') {
      close(false)
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      typeTo(event.key, event.timeStamp)
    }
  }

  return (
    <>
      <button
        ref={button}
        id={id}
        type="button"
        className={['select-button', className].filter(Boolean).join(' ')}
        disabled={disabled}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => (open ? close(false) : show())}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            show()
          }
        }}
      >
        <span className="select-value">{options[chosen]?.label ?? ''}</span>
        <svg className="select-chevron" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>
      {open &&
        createPortal(
          <ul
            ref={list}
            id={listId}
            className="select-panel"
            role="listbox"
            tabIndex={-1}
            aria-label={label}
            aria-activedescendant={`${listId}-${active}`}
            style={place ?? { visibility: 'hidden', left: 0, top: 0 }}
            onKeyDown={onListKeyDown}
          >
            {options.map((option, index) => (
              <li
                key={option.value}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === chosen}
                className={[
                  'select-option',
                  index === chosen && 'chosen',
                  index === active && 'active'
                ]
                  .filter(Boolean)
                  .join(' ')}
                onPointerMove={() => index !== active && setActive(index)}
                onClick={() => pick(index)}
              >
                {option.label}
              </li>
            ))}
          </ul>,
          document.body
        )}
    </>
  )
}

export default Select
