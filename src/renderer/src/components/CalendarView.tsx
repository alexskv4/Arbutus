import { useEffect, useRef, useState } from 'react'
import type { TreeNode } from '../../../shared/types'
import {
  categoriesOf,
  categoryColours,
  eventColour,
  dayOf,
  fieldsOf,
  lanes,
  occurrenceKey,
  occurrences,
  onDay,
  showTime,
  showTimes,
  type CalendarEvent,
  type EventFields,
  type Occurrence
} from '../calendar/events'
import {
  addEvent,
  changeEvent,
  deleteEvent,
  setCategoryColour,
  useCalendar
} from '../calendar/useCalendar'
import {
  addDays,
  addMonths,
  dayNumber,
  today as todayIs,
  weekday,
  weekStart,
  type Day
} from '../greenhouse/dates'
import { messageOf } from '../errors'
import { slideMonth } from '../slideMonth'
import CategoriesDialog from './CategoriesDialog'
import EventEditor from './EventEditor'
import MonthPicker from './MonthPicker'

// The calendar: a month of days with what's on each, and the day picked beside it,
// all from the month notes in the Calendar folder (calendar/events.ts).

interface CalendarViewProps {
  tree: TreeNode[]
  // Opens a note (the month note an event is in).
  onOpen: (path: string) => void
  // After a month note's made: the garden's contents have changed.
  onPlanted: () => Promise<void>
}

// How many events a day shows in the month before "+ N more".
const SHOWN_IN_DAY = 3
// How far a finger moves sideways across the month to swipe to another.
const SWIPE = 60

const DAY_MS = 86_400_000
const asDate = (day: Day): Date => new Date(dayNumber(day) * DAY_MS)
const firstOfMonth = (day: Day): Day => `${day.slice(0, 8)}01`
const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`

// "November 2026".
const monthTitle = (day: Day): string =>
  asDate(day).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })

// "Tuesday, November 3".
const longDate = (day: Day): string =>
  asDate(day).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC'
  })

// The weeks showing the month `day` is in, Monday first: whole weeks, from the one
// with the 1st in it to the one with the last day.
function monthDays(day: Day): Day[] {
  const first = weekStart(firstOfMonth(day))
  const last = addDays(addMonths(firstOfMonth(day), 1), -1)
  const weeks = Math.floor((dayNumber(last) - dayNumber(first)) / 7) + 1
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(first, i))
}

function CalendarView({ tree, onOpen, onPlanted }: CalendarViewProps): React.JSX.Element {
  const [now, setNow] = useState(todayIs)
  const [selected, setSelected] = useState<Day>(todayIs)
  // The month shown. Picking a day in the next or last month's days around it
  // doesn't move it; the arrows, Today, and the keyboard do.
  const [month, setMonth] = useState<Day>(() => firstOfMonth(todayIs()))
  const [dialog, setDialog] = useState<
    { kind: 'new'; day: Day } | { kind: 'edit'; event: CalendarEvent } | null
  >(null)
  const [notice, setNotice] = useState<string | null>(null)
  const { events, chosen, reload } = useCalendar(tree)
  const [editingCategories, setEditingCategories] = useState(false)
  const grid = useRef<HTMLDivElement>(null)
  // The month's name, which slides along with the month.
  const title = useRef<HTMLSpanElement>(null)
  const [choosingMonth, setChoosingMonth] = useState(false)
  const closeMonthPicker = (): void => setChoosingMonth(false)
  // Where a finger went down on the month, to swipe to the next or last one.
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null)
  // A swipe just happened: the click it ends with doesn't pick a day.
  const swiped = useRef(false)
  // The date of the month last picked by hand, which moving by month keeps to.
  const dateWanted = useRef(Number(todayIs().slice(8)))

  // Midnight moves today on.
  useEffect(() => {
    const timer = setInterval(() => setNow(todayIs()), 60_000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 5000)
    return () => clearTimeout(timer)
  }, [notice])

  const days = monthDays(month)
  const shown = occurrences(events, days[0], days.at(-1)!)
  // Which row each event over more than one day takes, week by week.
  const rows = lanes(shown, days)
  const categories = categoriesOf(events)
  const categoryColour = categoryColours(categories, chosen)
  const todays = occurrences(events, now, now)
  const picked =
    selected >= days[0] && selected <= days.at(-1)!
      ? onDay(shown, selected)
      : occurrences(events, selected, selected)

  // What a day shows: the bars of events over more than one day, each in its row
  // (with gaps where a row's empty that day, so bars run straight), then the rest.
  const dayRows = (day: Day): (Occurrence | null)[] => {
    const monday = weekStart(day)
    const spans = onDay(shown, day).filter((one) => one.day !== one.last)
    const slots: (Occurrence | null)[] = []
    for (const one of spans) slots[rows.get(`${occurrenceKey(one)}@${monday}`) ?? 0] = one
    return [
      ...Array.from(slots, (one) => one ?? null),
      ...onDay(shown, day).filter((one) => one.day === one.last)
    ]
  }

  const chip = (one: Occurrence, day: Day): React.JSX.Element => {
    const { event } = one
    const span = one.day !== one.last
    // A bar shows its name where it starts, and again at the start of each week.
    const named = !span || day === one.day || weekday(day) === 1
    const classes = ['calendar-chip']
    if (span) {
      classes.push('span')
      if (day === one.day) classes.push('starts')
      if (day === one.last) classes.push('ends')
      // On into the next day's box, unless the week ends here.
      else if (weekday(day) !== 0) classes.push('continues')
    }
    return (
      <button
        key={occurrenceKey(one)}
        className={classes.join(' ')}
        style={{ '--category': eventColour(event, categoryColour) } as React.CSSProperties}
        tabIndex={-1}
        aria-label={event.title || '(untitled)'}
        onClick={(click) => {
          click.stopPropagation()
          setSelected(day)
          setDialog({ kind: 'edit', event })
        }}
        onDoubleClick={(click) => click.stopPropagation()}
      >
        {named && event.start && (day === one.day || !span) && (
          <span className="calendar-chip-time">{showTime(event.start)}</span>
        )}
        <span className="calendar-chip-title">{named ? event.title || '(untitled)' : ' '}</span>
      </button>
    )
  }

  // The day picked on going to another month (`to`, its 1st): today in this month;
  // otherwise the date last picked by hand, or the month's last day if it's
  // shorter (and the next month goes back to the date, rather than drifting).
  const dayIn = (to: Day): Day => {
    if (to === firstOfMonth(now)) return now
    const last = Number(addDays(addMonths(to, 1), -1).slice(8))
    return `${to.slice(0, 8)}${String(Math.min(dateWanted.current, last)).padStart(2, '0')}`
  }

  // Picking a day: with `follow`, the month shown slides to its month if it's in
  // another (its name with it), and with `focus`, the keyboard's focus goes too.
  // `byMonth`: moving by month, which keeps the date wanted as it is.
  const pick = (day: Day, { follow = false, focus = false, byMonth = false } = {}): void => {
    if (!byMonth) dateWanted.current = Number(day.slice(8))
    const to = firstOfMonth(day)
    if (follow && to !== month) {
      slideMonth(
        grid.current,
        to > month ? 1 : -1,
        () => {
          setSelected(day)
          setMonth(to)
        },
        [title.current]
      )
    } else setSelected(day)
    if (focus) {
      requestAnimationFrame(() =>
        grid.current?.querySelector<HTMLElement>(`[data-day="${day}"]`)?.focus()
      )
    }
  }

  // Runs a change to the notes, then reads them again (and the garden, if a month
  // note was made).
  const change = async (work: () => Promise<boolean | void>): Promise<void> => {
    try {
      if (await work()) await onPlanted()
    } catch (error) {
      setNotice(messageOf(error))
    }
    reload()
  }

  const atToday = selected === now && month === firstOfMonth(now)

  // Swiping across the month with a finger (or pen) goes to the next or last one.
  const onSwipeStart = (event: React.PointerEvent): void => {
    if (event.pointerType === 'mouse' || !event.isPrimary) return
    swipe.current = { x: event.clientX, y: event.clientY, id: event.pointerId }
  }
  const onSwipeEnd = (event: React.PointerEvent): void => {
    const start = swipe.current
    swipe.current = null
    if (!start || start.id !== event.pointerId) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (Math.abs(dx) < SWIPE || Math.abs(dy) > Math.abs(dx) * 0.6) return
    swiped.current = true
    setTimeout(() => (swiped.current = false), 400)
    pick(dayIn(addMonths(month, dx < 0 ? 1 : -1)), { follow: true, byMonth: true })
  }

  const onKeyDown = (event: React.KeyboardEvent): void => {
    const moves: Record<string, () => Day> = {
      ArrowLeft: () => addDays(selected, -1),
      ArrowRight: () => addDays(selected, 1),
      ArrowUp: () => addDays(selected, -7),
      ArrowDown: () => addDays(selected, 7),
      PageUp: () => dayIn(addMonths(firstOfMonth(selected), -1)),
      PageDown: () => dayIn(addMonths(firstOfMonth(selected), 1))
    }
    if (moves[event.key]) {
      event.preventDefault()
      const byMonth = event.key === 'PageUp' || event.key === 'PageDown'
      pick(moves[event.key](), { follow: true, focus: true, byMonth })
    } else if (event.key === 'Enter' && event.target === event.currentTarget) {
      event.preventDefault()
      setDialog({ kind: 'new', day: selected })
    }
  }

  return (
    <div className="calendar">
      {/* The month, with the arrows either side of its name, and Today beside
          them; its name opens a picker to jump to any month. */}
      <header className="calendar-header">
        <div>
          <nav className="calendar-nav" aria-label="Month">
            <button
              className="calendar-step"
              onClick={() => pick(dayIn(addMonths(month, -1)), { follow: true, byMonth: true })}
              aria-label="Previous month"
              title="Previous month (Page Up)"
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M10 3.5 5.5 8l4.5 4.5" />
              </svg>
            </button>
            <div className="calendar-title-holder">
              <h1>
                <button
                  className="calendar-title"
                  onClick={() => setChoosingMonth(!choosingMonth)}
                  aria-haspopup="dialog"
                  aria-expanded={choosingMonth}
                  title="Go to a month"
                >
                  {/* As wide as the year's longest month name, whatever the font or
                      language, so the arrows either side never move. */}
                  <span className="calendar-title-text">
                    {Array.from({ length: 12 }, (_, i) => (
                      <span key={i} className="calendar-title-sizer" aria-hidden="true">
                        {monthTitle(`${month.slice(0, 4)}-${String(i + 1).padStart(2, '0')}-01`)}
                      </span>
                    ))}
                    <span ref={title}>{monthTitle(month)}</span>
                  </span>
                  <svg className="select-chevron" viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M4 6l4 4 4-4" />
                  </svg>
                </button>
              </h1>
              {choosingMonth && (
                <MonthPicker
                  shown={month}
                  today={now}
                  onPick={(to) => {
                    setChoosingMonth(false)
                    pick(dayIn(to), { follow: true, byMonth: true })
                  }}
                  onClose={closeMonthPicker}
                />
              )}
            </div>
            <button
              className="calendar-step"
              onClick={() => pick(dayIn(addMonths(month, 1)), { follow: true, byMonth: true })}
              aria-label="Next month"
              title="Next month (Page Down)"
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M6 3.5 10.5 8 6 12.5" />
              </svg>
            </button>
            <button
              className={atToday ? 'calendar-today' : 'calendar-today away'}
              onClick={() => pick(now, { follow: true })}
              disabled={atToday}
              title={atToday ? undefined : 'Back to today'}
            >
              Today
            </button>
          </nav>
          <p className="greenhouse-summary">
            {todays.length === 0
              ? 'Nothing on today.'
              : `${plural(todays.length, 'thing')} on today.`}
          </p>
        </div>
        <div className="greenhouse-header-buttons">
          <button className="greenhouse-add-task" onClick={() => setEditingCategories(true)}>
            Categories
          </button>
          <button
            className="greenhouse-plant"
            onClick={() => setDialog({ kind: 'new', day: selected })}
          >
            + Add event
          </button>
        </div>
      </header>

      {editingCategories && (
        <CategoriesDialog
          categories={categories}
          chosen={chosen}
          onChange={(category, colour) => change(() => setCategoryColour(tree, category, colour))}
          onClose={() => setEditingCategories(false)}
        />
      )}

      <div className="calendar-columns">
        <div
          ref={grid}
          className="calendar-month"
          role="grid"
          aria-label={monthTitle(month)}
          onKeyDown={onKeyDown}
          onPointerDown={onSwipeStart}
          onPointerUp={onSwipeEnd}
          onPointerCancel={() => (swipe.current = null)}
          onClickCapture={(event) => {
            if (swiped.current) event.stopPropagation()
          }}
        >
          {days.slice(0, 7).map((day) => (
            <span key={day} className="calendar-weekday" role="columnheader">
              {asDate(day).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })}
            </span>
          ))}
          {days.map((day) => {
            const on = dayRows(day)
            const count = on.filter((one) => one !== null).length
            // Too many: the last row that fits says how many more there are.
            const fits = on.length > SHOWN_IN_DAY ? SHOWN_IN_DAY - 1 : SHOWN_IN_DAY
            const hidden = on.slice(fits).filter((one) => one !== null).length
            const classes = ['calendar-day']
            if (day.slice(0, 7) !== month.slice(0, 7)) classes.push('outside')
            if (day === now) classes.push('today')
            if (day === selected) classes.push('selected')
            return (
              <div
                key={day}
                className={classes.join(' ')}
                role="gridcell"
                data-day={day}
                tabIndex={day === selected ? 0 : -1}
                aria-selected={day === selected}
                aria-label={`${longDate(day)}${count ? `, ${plural(count, 'event')}` : ''}`}
                onClick={() => pick(day)}
                onDoubleClick={() => setDialog({ kind: 'new', day })}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && event.target === event.currentTarget) {
                    event.preventDefault()
                    setDialog({ kind: 'new', day })
                  }
                }}
              >
                <span className="calendar-date">{Number(day.slice(8))}</span>
                {on
                  .slice(0, fits)
                  .map((one, row) =>
                    one ? chip(one, day) : <span key={`gap-${row}`} className="calendar-chip-gap" />
                  )}
                {hidden > 0 && <span className="calendar-more">+{hidden} more</span>}
              </div>
            )
          })}
        </div>

        <section className="calendar-agenda" aria-label={longDate(selected)}>
          <h2>{selected === now ? `Today, ${longDate(selected)}` : longDate(selected)}</h2>
          {picked.length === 0 ? (
            <p className="calendar-nothing">Nothing planned.</p>
          ) : (
            <ul className="calendar-events">
              {picked.map((one) => {
                const { event } = one
                const details = [
                  one.day !== one.last && dayOf(one, selected),
                  event.category,
                  event.repeat && `↻ ${event.repeat.written}`
                ].filter(Boolean)
                return (
                  <li key={occurrenceKey(one)}>
                    <button
                      className="calendar-event"
                      style={
                        { '--category': eventColour(event, categoryColour) } as React.CSSProperties
                      }
                      onClick={() => setDialog({ kind: 'edit', event })}
                    >
                      <span className="calendar-event-time">{showTimes(one)}</span>
                      <span className="calendar-event-title">{event.title || '(untitled)'}</span>
                      {details.length > 0 && (
                        <span className="calendar-event-detail">{details.join(' · ')}</span>
                      )}
                      {event.notes.length > 0 && (
                        <span className="calendar-event-notes">
                          {event.notes.map((line) => line.trim()).join(' ')}
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          <button
            className="greenhouse-add-task calendar-add-here"
            onClick={() => setDialog({ kind: 'new', day: selected })}
          >
            + Add on this day
          </button>
        </section>
      </div>

      {events.length === 0 && (
        <p className="greenhouse-empty">
          Your events live in the Calendar folder, a note for each month, one line an event,
          <br />
          so you can read and change them in any note too. Double-click a day, or use + Add event,
          to plan something.
        </p>
      )}

      {dialog?.kind === 'new' && (
        <EventEditor
          heading="New event"
          initial={{ title: '', day: dialog.day }}
          categories={categories}
          chosen={chosen}
          onSave={(fields: EventFields) => {
            setDialog(null)
            pick(fields.day, { follow: true })
            change(() => addEvent(tree, fields))
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'edit' && (
        <EventEditor
          heading="Edit event"
          initial={fieldsOf(dialog.event)}
          categories={categories}
          chosen={chosen}
          onSave={(fields) => {
            setDialog(null)
            change(() => changeEvent(tree, dialog.event, fields))
          }}
          onDelete={() => {
            setDialog(null)
            change(() => deleteEvent(dialog.event))
          }}
          onOpenNote={() => {
            setDialog(null)
            onOpen(dialog.event.path)
          }}
          onClose={() => setDialog(null)}
        />
      )}

      {notice && (
        <p className="garden-problem" role="status">
          {notice}
        </p>
      )}
    </div>
  )
}

export default CalendarView
