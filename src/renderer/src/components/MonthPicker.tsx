import { useEffect, useRef, useState } from 'react'
import { dayNumber, type Day } from '../greenhouse/dates'

// Jumping to a month: the calendar's title opens this, a year (with arrows to the
// years either side) and its twelve months. The month shown is picked out, and
// this month is ringed. Escape or a press anywhere else closes it.

interface MonthPickerProps {
  // The first of the month shown, and today.
  shown: Day
  today: Day
  onPick: (month: Day) => void
  onClose: () => void
}

const pad = (n: number): string => String(n).padStart(2, '0')

// "Jan", "Feb"...
const shortMonth = (month: number): string =>
  new Date(dayNumber(`2000-${pad(month)}-01`) * 86_400_000).toLocaleDateString(undefined, {
    month: 'short',
    timeZone: 'UTC'
  })

function MonthPicker({ shown, today, onPick, onClose }: MonthPickerProps): React.JSX.Element {
  const [year, setYear] = useState(Number(shown.slice(0, 4)))
  const panel = useRef<HTMLDivElement>(null)

  // The month shown has the keyboard to start with.
  useEffect(() => {
    const months = panel.current
    ;(
      months?.querySelector<HTMLElement>('.month-choice.chosen') ??
      months?.querySelector<HTMLElement>('.month-choice')
    )?.focus()
  }, [])

  useEffect(() => {
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Element
      // Not the title that opened it: pressing that again closes it by itself.
      if (!panel.current?.contains(target) && !target.closest('.calendar-title')) onClose()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [onClose])

  return (
    <div
      ref={panel}
      className="month-picker"
      role="dialog"
      aria-label="Go to a month"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          // Only this: not the calendar around it.
          event.preventDefault()
          event.stopPropagation()
          onClose()
        }
      }}
    >
      <div className="date-panel-head">
        <button
          type="button"
          className="date-panel-step"
          onClick={() => setYear(year - 1)}
          aria-label="Previous year"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M10 3.5 5.5 8l4.5 4.5" />
          </svg>
        </button>
        <span className="date-panel-month" aria-live="polite">
          {year}
        </span>
        <button
          type="button"
          className="date-panel-step"
          onClick={() => setYear(year + 1)}
          aria-label="Next year"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M6 3.5 10.5 8 6 12.5" />
          </svg>
        </button>
      </div>
      <div className="month-grid">
        {Array.from({ length: 12 }, (_, i) => {
          const month = `${year}-${pad(i + 1)}-01`
          const classes = ['month-choice']
          if (month === shown) classes.push('chosen')
          if (month === today.slice(0, 8) + '01') classes.push('current')
          return (
            <button
              key={month}
              type="button"
              className={classes.join(' ')}
              aria-pressed={month === shown}
              onClick={() => onPick(month)}
            >
              {shortMonth(i + 1)}
            </button>
          )
        })}
      </div>
      <div className="date-panel-foot">
        <button
          type="button"
          className="quick-date"
          onClick={() => onPick(`${today.slice(0, 8)}01`)}
        >
          This month
        </button>
      </div>
    </div>
  )
}

export default MonthPicker
