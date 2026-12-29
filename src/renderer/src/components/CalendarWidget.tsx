import {
  categoriesOf,
  categoryColours,
  eventColour,
  dayOf,
  isOn,
  occurrenceKey,
  occurrences,
  showTime,
  type CalendarEvent,
  type Colour,
  type Occurrence
} from '../calendar/events'
import { addDays, addMonths, dayNumber, shortDate, weekStart, type Day } from '../greenhouse/dates'

// The calendar in small, in the greenhouse: this month, a dot on each day with
// something on, and what's on today and the next few days. Pressed, it opens the
// calendar.

interface CalendarWidgetProps {
  events: CalendarEvent[]
  // The colours chosen for categories, by name in lower case.
  chosen: ReadonlyMap<string, Colour>
  day: Day
  onOpen: () => void
}

// How far ahead "Coming up" looks, and how many of each it lists.
const AHEAD_DAYS = 7
const LISTED = 3
// The most dots a day shows.
const DOTS = 3

const DAY_MS = 86_400_000
const asDate = (day: Day): Date => new Date(dayNumber(day) * DAY_MS)

function CalendarWidget({ events, chosen, day, onOpen }: CalendarWidgetProps): React.JSX.Element {
  const first = `${day.slice(0, 8)}01`
  const start = weekStart(first)
  const last = addDays(addMonths(first, 1), -1)
  const weeks = Math.floor((dayNumber(last) - dayNumber(start)) / 7) + 1
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i))
  // What's on each day (all the days of those over more than one included).
  const shown = occurrences(events, start, days.at(-1)!)
  // On today: those under way since before today too.
  const today = occurrences(events, day, day)
  // Coming up: only what's still to start.
  const soon = occurrences(events, addDays(day, 1), addDays(day, AHEAD_DAYS)).filter(
    (one) => one.day > day
  )
  const categoryColour = categoryColours(categoriesOf(events), chosen)
  // A dot for each colour on a day, in the order they come (as in the calendar).
  const dotsOn = (cell: Day): string[] =>
    [
      ...new Set(
        shown.filter((one) => isOn(one, cell)).map((one) => eventColour(one.event, categoryColour))
      )
    ].slice(0, DOTS)

  const row = (one: Occurrence, showDay: boolean): React.JSX.Element => {
    const { event } = one
    const when = showDay
      ? shortDate(one.day)
      : one.day !== one.last
        ? dayOf(one, day)
        : event.start
          ? showTime(event.start)
          : 'All day'
    return (
      <span
        key={occurrenceKey(one)}
        className="calendar-widget-event"
        style={{ '--category': eventColour(event, categoryColour) } as React.CSSProperties}
      >
        <span className="calendar-widget-when">{when}</span>
        <span className="calendar-widget-title">{event.title || '(untitled)'}</span>
      </span>
    )
  }

  return (
    <section className="greenhouse-section">
      <h2>Calendar</h2>
      <button
        className="calendar-widget"
        onClick={onOpen}
        aria-label={`Open the calendar. ${today.length === 0 ? 'Nothing' : today.length} on today.`}
      >
        <span className="calendar-widget-month">
          {asDate(day).toLocaleDateString(undefined, { month: 'long', timeZone: 'UTC' })}
        </span>
        <span className="calendar-widget-grid" aria-hidden="true">
          {days.map((cell) => {
            const dots = dotsOn(cell)
            return (
              <span
                key={cell}
                className={[
                  'calendar-widget-day',
                  cell.slice(0, 7) !== day.slice(0, 7) && 'outside',
                  cell === day && 'today'
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                {Number(cell.slice(8))}
                {dots.length > 0 && (
                  <span className="calendar-widget-dots">
                    {dots.map((colour) => (
                      <span key={colour} style={{ '--category': colour } as React.CSSProperties} />
                    ))}
                  </span>
                )}
              </span>
            )
          })}
        </span>
        <span className="calendar-widget-list">
          {today.length === 0 ? (
            <span className="calendar-widget-quiet">Nothing on today.</span>
          ) : (
            today.slice(0, LISTED).map((found) => row(found, false))
          )}
          {today.length > LISTED && (
            <span className="calendar-widget-quiet">and {today.length - LISTED} more today</span>
          )}
          {soon.length > 0 && <span className="calendar-widget-heading">Coming up</span>}
          {soon.slice(0, LISTED).map((found) => row(found, true))}
        </span>
      </button>
    </section>
  )
}

export default CalendarWidget
