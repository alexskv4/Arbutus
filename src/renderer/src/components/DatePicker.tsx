import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  addDays,
  addMonths,
  dayNumber,
  shortDate,
  today,
  weekStart,
  type Day
} from '../greenhouse/dates'
import { slideMonth } from '../slideMonth'

// Picking a day: a button showing it, which opens a calendar in the theme's colours
// (the browser's own date input can't be themed). Weeks start on Monday, as
// everywhere else in the greenhouse. Arrow keys move a day or a week, Page Up and
// Down a month, Enter picks, Escape closes.

interface DatePickerProps {
  value: Day | ''
  onChange: (day: Day | '') => void
  // The last day that can be picked, if any.
  max?: Day
  // Whether it can be set back to no day at all, and what to call that.
  empty?: string
  label: string
  className?: string
}

const DAY_MS = 86_400_000
const asDate = (day: Day): Date => new Date(dayNumber(day) * DAY_MS)

// "October 2026".
const monthTitle = (day: Day): string =>
  asDate(day).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })

const firstOfMonth = (day: Day): Day => `${day.slice(0, 8)}01`

// The six weeks shown for the month `day` is in, Monday first.
function weeksOf(day: Day): Day[] {
  const first = weekStart(firstOfMonth(day))
  return Array.from({ length: 42 }, (_, i) => addDays(first, i))
}

// The gap between the button and the calendar, and between the calendar and the
// window's edges.
const GAP = 6
const EDGE = 16

function DatePicker(props: DatePickerProps): React.JSX.Element {
  const { value, onChange, max, empty, label, className } = props
  const [open, setOpen] = useState(false)
  // The month shown, and the day the keyboard is on.
  const [focused, setFocused] = useState<Day>(value || today())
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)

  // The keyboard's day moves to `day`; to another month, it slides there.
  const moveTo = (day: Day): void => {
    const from = firstOfMonth(focused)
    const to = firstOfMonth(day)
    if (from === to) setFocused(day)
    else slideMonth(grid.current, to > from ? 1 : -1, () => setFocused(day))
  }
  const now = today()
  const tooLate = (day: Day): boolean => max !== undefined && day > max

  const show = (): void => {
    setFocused(value || (max && max < now ? max : now))
    setPlace(null)
    setOpen(true)
  }
  const close = (refocus: boolean): void => {
    setOpen(false)
    if (refocus) button.current?.focus()
  }
  const pick = (day: Day | ''): void => {
    if (day && tooLate(day)) return
    onChange(day)
    close(true)
  }

  // Under the button, or over it if there isn't room below; never off the window.
  useLayoutEffect(() => {
    if (!open || !button.current || !panel.current) return
    const anchor = button.current.getBoundingClientRect()
    const { width, height } = panel.current.getBoundingClientRect()
    const below = anchor.bottom + GAP
    const top =
      below + height <= window.innerHeight - EDGE || anchor.top - GAP - height < EDGE
        ? below
        : anchor.top - GAP - height
    const left = Math.max(EDGE, Math.min(anchor.left, window.innerWidth - EDGE - width))
    setPlace({ left, top: Math.max(EDGE, top) })
  }, [open])

  // The keyboard's day keeps the focus as it moves.
  useEffect(() => {
    if (!open || !place) return
    panel.current?.querySelector<HTMLElement>(`[data-day="${focused}"]`)?.focus()
  }, [open, place, focused])

  // A press anywhere else closes it.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node
      if (!panel.current?.contains(target) && !button.current?.contains(target)) close(false)
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [open])

  const onKeyDown = (event: React.KeyboardEvent): void => {
    const moves: Record<string, () => Day> = {
      ArrowLeft: () => addDays(focused, -1),
      ArrowRight: () => addDays(focused, 1),
      ArrowUp: () => addDays(focused, -7),
      ArrowDown: () => addDays(focused, 7),
      PageUp: () => addMonths(focused, -1),
      PageDown: () => addMonths(focused, 1)
    }
    if (event.key === 'Escape') {
      // Only the calendar: not the dialog it's in.
      event.stopPropagation()
      event.preventDefault()
      close(true)
    } else if (moves[event.key]) {
      event.preventDefault()
      moveTo(moves[event.key]())
    }
  }

  const shown = firstOfMonth(focused)
  const weekdays = weeksOf(now).slice(0, 7)

  return (
    <>
      <button
        ref={button}
        type="button"
        className={['date-picker', value ? '' : 'unset', className].filter(Boolean).join(' ')}
        onClick={() => (open ? close(false) : show())}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <svg className="date-picker-icon" viewBox="0 0 16 16" aria-hidden="true">
          <rect x="2" y="3" width="12" height="11" rx="2" />
          <path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" />
        </svg>
        {value ? shortDate(value) : (empty ?? 'Pick a day')}
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            className="date-panel"
            role="dialog"
            aria-label={label}
            style={place ?? { visibility: 'hidden', left: 0, top: 0 }}
            onKeyDown={onKeyDown}
          >
            <div className="date-panel-head">
              <button
                type="button"
                className="date-panel-step"
                onClick={() => moveTo(addMonths(focused, -1))}
                aria-label="Previous month"
              >
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M10 3.5 5.5 8l4.5 4.5" />
                </svg>
              </button>
              <span className="date-panel-month" aria-live="polite">
                {monthTitle(shown)}
              </span>
              <button
                type="button"
                className="date-panel-step"
                onClick={() => moveTo(addMonths(focused, 1))}
                disabled={max !== undefined && addMonths(shown, 1) > max}
                aria-label="Next month"
              >
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M6 3.5 10.5 8 6 12.5" />
                </svg>
              </button>
            </div>
            <div ref={grid} className="date-grid" role="grid" aria-label={monthTitle(shown)}>
              {weekdays.map((day) => (
                <span key={day} className="date-weekday" role="columnheader">
                  {asDate(day).toLocaleDateString(undefined, {
                    weekday: 'narrow',
                    timeZone: 'UTC'
                  })}
                </span>
              ))}
              {weeksOf(shown).map((day) => {
                const classes = ['date-day']
                if (day.slice(0, 7) !== shown.slice(0, 7)) classes.push('outside')
                if (day === now) classes.push('today')
                if (day === value) classes.push('selected')
                return (
                  <button
                    key={day}
                    type="button"
                    className={classes.join(' ')}
                    data-day={day}
                    tabIndex={day === focused ? 0 : -1}
                    disabled={tooLate(day)}
                    onClick={() => pick(day)}
                    // Pressed, a day isn't focused first: focusing a day in the next
                    // month would move the calendar there before the click landed,
                    // and the click would miss it.
                    onMouseDown={(event) => event.preventDefault()}
                    onFocus={() => day !== focused && setFocused(day)}
                    aria-label={shortDate(day)}
                    aria-pressed={day === value}
                  >
                    {Number(day.slice(8))}
                  </button>
                )
              })}
            </div>
            <div className="date-panel-foot">
              <button
                type="button"
                className="quick-date"
                onClick={() => pick(now)}
                disabled={tooLate(now)}
              >
                Today
              </button>
              {empty !== undefined && (
                <button type="button" className="quick-date" onClick={() => pick('')}>
                  {empty}
                </button>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  )
}

export default DatePicker
