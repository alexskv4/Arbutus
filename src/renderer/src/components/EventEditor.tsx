import { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  categoryColours,
  categoryName,
  cleanTime,
  showTime,
  type Colour,
  type EventFields
} from '../calendar/events'
import { addDays, daysBetween, relativeDay, shortDate, type Day } from '../greenhouse/dates'
import { describeSchedule, type Schedule } from '../greenhouse/schedule'
import ColourSwatches from './ColourSwatches'
import DatePicker from './DatePicker'
import SchedulePicker from './SchedulePicker'
import Select from './Select'

// The event dialog: what's happening, which day, what time (or all day), its
// category, and whether it repeats. It writes the event's line (calendar/events.ts)
// so nobody has to.

interface EventEditorProps {
  heading: string
  initial: EventFields
  // The categories already in use, to pick from, and those given colours (by name
  // in lower case).
  categories: string[]
  chosen: ReadonlyMap<string, Colour>
  onSave: (fields: EventFields) => void
  onDelete?: () => void
  // Opens the month note it's in.
  onOpenNote?: () => void
  onClose: () => void
}

// Every quarter of an hour, and `keep` too if it's in between (written by hand).
function timesOfDay(keep: (string | undefined)[]): string[] {
  const times = Array.from(
    { length: 96 },
    (_, i) =>
      `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`
  )
  for (const time of keep) if (time && !times.includes(time)) times.push(time)
  return times.sort()
}

// An hour on, or the end of the day.
function hourAfter(time: string): string {
  const [hours, minutes] = time.split(':').map(Number)
  return hours >= 23
    ? '23:59'
    : `${String(hours + 1).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

// "Today", or "On Tue, Dec 29"; with `from`, "From today", "From Tue, Dec 29".
function dayWords(day: Day, from = false): string {
  const words = relativeDay(day)
  if (from) return `From ${words}`
  return /^\d|^[A-Z]/.test(words) ? `On ${words}` : words[0].toUpperCase() + words.slice(1)
}

function summary(day: Day, endDay: Day | '', schedule: Schedule | null): string {
  const when = endDay
    ? `${dayWords(day, true)} until ${relativeDay(endDay)} (${daysBetween(day, endDay) + 1} days)`
    : dayWords(day)
  if (!schedule) return `${when}.`
  return `${when}, then ${describeSchedule(schedule)}. Changes apply every time it comes round.`
}

function EventEditor(props: EventEditorProps): React.JSX.Element {
  const { heading, initial, categories, chosen, onSave, onDelete, onOpenNote, onClose } = props
  const id = useId()
  const [title, setTitle] = useState(initial.title)
  const [day, setDay] = useState<Day>(initial.day)
  // The last day, for an event over more than one; '' is the same day.
  const [endDay, setEndDay] = useState<Day | ''>(initial.endDay ?? '')
  const manyDays = !!endDay && endDay > day
  const [allDay, setAllDay] = useState(!initial.start)
  const [start, setStart] = useState(initial.start ?? '09:00')
  const [end, setEnd] = useState(initial.start ? (initial.end ?? '') : '10:00')
  const [category, setCategory] = useState(initial.category ?? '')
  const [schedule, setSchedule] = useState<Schedule | null>(initial.repeat ?? null)
  // Its own colour; null takes its category's.
  const [colour, setColour] = useState<Colour | null>(initial.colour ?? null)

  // Escape closes it, wherever the focus is.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const times = timesOfDay([initial.start, initial.end])
  // On the same day it ends after it starts; on a later day, any time.
  const ends = manyDays ? times : times.filter((time) => time > start)
  const cleanCategory = categoryName(category)
  // The colours as they'll be once it's saved, a new category and all.
  const categoryColour = categoryColours(
    [...categories, ...(cleanCategory ? [cleanCategory] : [])],
    chosen
  )

  return createPortal(
    <div
      className="settings-backdrop"
      onPointerDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <form
        className="task-editor event-editor"
        role="dialog"
        aria-label={heading}
        onSubmit={(event) => {
          event.preventDefault()
          if (!title.trim() || !day) return
          const from = allDay ? null : cleanTime(start)
          const to = from && end ? cleanTime(end) : null
          onSave({
            day,
            ...(manyDays && { endDay }),
            ...(from && { start: from }),
            ...(from && to && (manyDays || to > from) && { end: to }),
            title: title.trim(),
            ...(cleanCategory && { category: cleanCategory }),
            ...(colour && { colour }),
            ...(schedule && { repeat: schedule })
          })
        }}
      >
        <h2>{heading}</h2>
        <input
          className="plant-name task-editor-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="What's happening?"
          aria-label="What's happening"
          autoFocus
        />

        <div className="schedule-row">
          <span className="schedule-label">Day</span>
          <DatePicker
            className="task-editor-date"
            value={day}
            onChange={(next) => {
              if (!next) return
              // Moving the start moves the end with it, so it lasts as long.
              if (manyDays) setEndDay(addDays(endDay, daysBetween(day, next)))
              setDay(next)
            }}
            label="Which day"
          />
        </div>

        <div className="schedule-row">
          <span className="schedule-label">Until</span>
          <DatePicker
            className="task-editor-date"
            value={manyDays ? endDay : ''}
            // A day on or before the start: back to just the one day.
            onChange={(next) => setEndDay(next && next > day ? next : '')}
            empty="Same day"
            label="The last day"
          />
        </div>

        <div className="schedule-row">
          <span className="schedule-label">Time</span>
          <span className="event-times">
            <button
              type="button"
              className={allDay ? 'quick-date selected' : 'quick-date'}
              aria-pressed={allDay}
              onClick={() => setAllDay(!allDay)}
            >
              All day
            </button>
            {!allDay && (
              <>
                <Select
                  className="schedule-select event-time"
                  value={start}
                  options={times.map((time) => ({ value: time, label: showTime(time) }))}
                  onChange={(next) => {
                    // On one day, the end keeps after the start: an hour on, if it isn't.
                    if (!manyDays && end && end <= next) setEnd(hourAfter(next))
                    setStart(next)
                  }}
                  label="Starts at"
                />
                <span aria-hidden="true">to</span>
                <Select
                  className="schedule-select event-time"
                  value={end}
                  options={[
                    { value: '', label: 'No end time' },
                    ...[...new Set([...ends, ...(end && (manyDays || end > start) ? [end] : [])])]
                      .sort()
                      .map((time) => ({ value: time, label: showTime(time) }))
                  ]}
                  onChange={setEnd}
                  label={manyDays ? 'Ends at, on the last day' : 'Ends at'}
                />
                {manyDays && <span>on {shortDate(endDay)}</span>}
              </>
            )}
          </span>
        </div>

        <label className="schedule-row" htmlFor={`${id}-category`}>
          <span className="schedule-label">Category</span>
          <span className="event-category">
            <span
              className="event-category-dot"
              style={{ background: categoryColour(cleanCategory || undefined) }}
              aria-hidden="true"
            />
            <input
              id={`${id}-category`}
              className="plant-name"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              placeholder={
                categories.length ? 'A new one, or pick one below' : 'None (Work, Family…)'
              }
              // Picked from the buttons below, in the theme's colours, rather than
              // the browser's own suggestion list.
              autoComplete="off"
            />
          </span>
        </label>
        {categories.length > 0 && (
          <div className="schedule-row">
            <span className="schedule-label" />
            <span className="task-editor-quick">
              {categories.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={cleanCategory === name ? 'quick-date selected' : 'quick-date'}
                  onClick={() => setCategory(cleanCategory === name ? '' : name)}
                >
                  <span
                    className="event-category-dot"
                    style={{ background: categoryColour(name) }}
                    aria-hidden="true"
                  />
                  {name}
                </button>
              ))}
            </span>
          </div>
        )}

        <div className="schedule-row">
          <span className="schedule-label">Colour</span>
          <ColourSwatches
            value={colour}
            onChange={setColour}
            auto={categoryColour(cleanCategory || undefined)}
            autoLabel={cleanCategory ? 'Category’s' : 'Plain'}
            label="Its colour"
          />
        </div>

        <SchedulePicker value={schedule} onChange={setSchedule} forTasks />

        <p className="schedule-reading">{summary(day, manyDays ? endDay : '', schedule)}</p>

        <div className="greenhouse-planting-buttons">
          {onDelete && (
            <button type="button" className="plant-kind task-editor-delete" onClick={onDelete}>
              Delete event
            </button>
          )}
          {onOpenNote && (
            <button type="button" className="plant-kind" onClick={onOpenNote}>
              Open its note
            </button>
          )}
          <button type="button" className="plant-kind" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="plant-submit" disabled={!title.trim()}>
            Save
          </button>
        </div>
      </form>
    </div>,
    document.body
  )
}

export default EventEditor
