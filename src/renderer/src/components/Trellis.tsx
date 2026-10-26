import { useEffect, useState } from 'react'
import { addDays, shortDate, type Day } from '../greenhouse/dates'
import {
  formatChange,
  formatNumber,
  formatTime,
  isBetter,
  isTime,
  reached,
  readNumber,
  readValue,
  showValue,
  since,
  writeValue,
  stepFor,
  summary,
  weekChange,
  type Better,
  type Tracker,
  type TrackerSettings
} from '../greenhouse/trackers'
import type { LeafStyle } from '../plants'
import { messageOf } from '../errors'
import ConfirmDialog from './ConfirmDialog'
import TrackerVine from './TrackerVine'

// The greenhouse's trellis: trackers (trackers.ts), each a vine climbing with the
// numbers logged. A card for each, to log today's number in a tap or two, and
// their details: the whole vine over a week, month, year or all time, every entry,
// and the tracker's settings.

// How many days a card's vine shows.
const CARD_DAYS = 30

// "+0.6 kg this week", coloured good or bad by which way is better.
function Change({ tracker }: { tracker: Tracker }): React.JSX.Element | null {
  const change = weekChange(tracker.entries)
  if (change === undefined) return null
  const verdict = change === 0 ? '' : isBetter(change, tracker.better) ? ' good' : ' bad'
  return (
    <span className={`tracker-change${verdict}`}>{formatChange(change, tracker)} this week</span>
  )
}

// How far it is to the goal, or that it's been reached.
function goalText(tracker: Tracker): string {
  const latest = tracker.entries.at(-1)
  if (tracker.goal === undefined) return ''
  if (!latest) return `Goal: ${showValue(tracker.goal, tracker)}`
  if (reached(tracker)) return 'Goal reached'
  return `${showValue(Math.abs(tracker.goal - latest.value), tracker)} to go`
}

interface LogProps {
  tracker: Tracker
  // What's already logged for the day, if anything.
  current?: number
  onLog: (value: number) => void
  // Logging for a day other than today (in the details).
  label?: string
}

// Whole numbers typed into the hours and minutes boxes, as minutes; undefined
// until one has something in it (or if either isn't a whole number).
function minutesOf(hours: string, minutes: string): number | undefined {
  if (hours.trim() === '' && minutes.trim() === '') return undefined
  if (!/^\d*$/.test(hours.trim()) || !/^\d*$/.test(minutes.trim())) return undefined
  return Number(hours || 0) * 60 + Number(minutes || 0)
}

// A number to log: − and + to nudge it from the last one, or type it. A time is
// typed as hours and minutes, in a box each.
function LogNumber({ tracker, current, onLog, label = 'Log' }: LogProps): React.JSX.Element {
  const [text, setText] = useState('')
  const [hours, setHours] = useState('')
  const [minutes, setMinutes] = useState('')
  const step = stepFor(tracker)
  const start = current ?? tracker.entries.at(-1)?.value ?? 0
  const value = tracker.time ? minutesOf(hours, minutes) : readNumber(text)
  const nudge = (by: number): void => {
    const next = Math.round(((value ?? start) + by) / step) * step
    if (!tracker.time) return setText(formatNumber(next))
    const total = Math.max(0, next)
    setHours(String(Math.floor(total / 60)))
    setMinutes(String(total % 60).padStart(2, '0'))
  }
  const submit = (): void => {
    if (value === undefined) return
    onLog(value)
    setText('')
    setHours('')
    setMinutes('')
  }
  return (
    <form
      className="tracker-log"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <button type="button" className="tracker-step" onClick={() => nudge(-step)} aria-label="Less">
        −
      </button>
      {tracker.time ? (
        <span className="tracker-time">
          <input
            inputMode="numeric"
            value={hours}
            onChange={(event) => setHours(event.target.value)}
            placeholder={String(Math.floor(start / 60))}
            aria-label={`${tracker.name}: hours`}
          />
          <span aria-hidden="true">h</span>
          <input
            inputMode="numeric"
            value={minutes}
            onChange={(event) => setMinutes(event.target.value)}
            placeholder={String(Math.round(start) % 60).padStart(2, '0')}
            aria-label={`${tracker.name}: minutes`}
          />
          <span aria-hidden="true">m</span>
        </span>
      ) : (
        <input
          inputMode="decimal"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={formatNumber(start)}
          aria-label={`${tracker.name}${tracker.unit ? ` in ${tracker.unit}` : ''}`}
        />
      )}
      <button type="button" className="tracker-step" onClick={() => nudge(step)} aria-label="More">
        +
      </button>
      <button type="submit" className="tracker-submit" disabled={value === undefined}>
        {current === undefined ? label : 'Change'}
      </button>
    </form>
  )
}

interface TrellisProps {
  trackers: Tracker[]
  day: Day
  leaves: LeafStyle
  onLog: (tracker: Tracker, day: Day, value: number) => void
  onOpen: (tracker: Tracker) => void
}

function Trellis({ trackers, day, leaves, onLog, onOpen }: TrellisProps): React.JSX.Element {
  const from = addDays(day, -(CARD_DAYS - 1))
  return (
    <section className="greenhouse-section greenhouse-trellis">
      <h2>Trellis</h2>
      <div className="tracker-cards">
        {trackers.map((tracker) => {
          const latest = tracker.entries.at(-1)
          const today = latest?.day === day ? latest.value : undefined
          return (
            <article key={tracker.path} className="tracker-card">
              <button
                className="tracker-card-top"
                onClick={() => onOpen(tracker)}
                title="See how it's grown"
              >
                <span className="tracker-name">{tracker.name}</span>
                {latest ? (
                  <span className="tracker-latest">{showValue(latest.value, tracker)}</span>
                ) : (
                  <span className="tracker-latest none">Nothing logged yet</span>
                )}
                <span className="tracker-detail">
                  <Change tracker={tracker} />
                  {goalText(tracker) && (
                    <span className="tracker-goal-text">{goalText(tracker)}</span>
                  )}
                </span>
                <TrackerVine
                  entries={since(tracker.entries, from)}
                  from={from}
                  to={day}
                  goal={tracker.goal}
                  better={tracker.better}
                  reached={reached(tracker)}
                  format={(value) => showValue(value, tracker)}
                  leaves={leaves}
                  width={260}
                  height={84}
                />
              </button>
              <LogNumber
                tracker={tracker}
                current={today}
                onLog={(value) => onLog(tracker, day, value)}
              />
            </article>
          )
        })}
      </div>
    </section>
  )
}

export default Trellis

// Which way is better: a pair of buttons.
function BetterPicker({
  value,
  onChange
}: {
  value: Better
  onChange: (better: Better) => void
}): React.JSX.Element {
  return (
    <div className="tracker-better" role="radiogroup" aria-label="Which way is better">
      {(['up', 'down'] as const).map((better) => (
        <button
          key={better}
          type="button"
          role="radio"
          aria-checked={value === better}
          className={value === better ? 'selected' : undefined}
          onClick={() => onChange(better)}
        >
          {better === 'up' ? '↑ Higher is better' : '↓ Lower is better'}
        </button>
      ))}
    </div>
  )
}

// A tracker's settings, as a form's fields.
function SettingsFields({
  unit,
  better,
  goal,
  onUnit,
  onBetter,
  onGoal
}: {
  unit: string
  better: Better
  goal: string
  onUnit: (unit: string) => void
  onBetter: (better: Better) => void
  onGoal: (goal: string) => void
}): React.JSX.Element {
  const time = isTime(unit)
  return (
    <div className="tracker-settings">
      <div className="tracker-better" role="radiogroup" aria-label="What it measures">
        {[false, true].map((kind) => (
          <button
            key={String(kind)}
            type="button"
            role="radio"
            aria-checked={time === kind}
            className={time === kind ? 'selected' : undefined}
            onClick={() => kind !== time && onUnit(kind ? 'time' : '')}
          >
            {kind ? 'A length of time' : 'A number'}
          </button>
        ))}
      </div>
      {!time && (
        <label>
          <span>Measured in</span>
          <input
            value={unit}
            onChange={(event) => onUnit(event.target.value)}
            placeholder="kg, pages, steps… (optional)"
          />
        </label>
      )}
      <BetterPicker value={better} onChange={onBetter} />
      <label>
        <span>Goal</span>
        <input
          inputMode={time ? 'text' : 'decimal'}
          value={goal}
          onChange={(event) => onGoal(event.target.value)}
          placeholder={time ? 'None, or like 2h 30m (optional)' : 'None (optional)'}
        />
      </label>
    </div>
  )
}

// What's wrong with a goal as typed, if anything.
function goalProblem(goal: string, unit: string): string | null {
  if (goal.trim() === '' || readValue(goal, isTime(unit)) !== undefined) return null
  return isTime(unit)
    ? 'The goal needs to be a length of time, like 2h 30m or 2:30.'
    : 'The goal needs to be a number.'
}

interface NewTrackerProps {
  onCreate: (name: string, settings: TrackerSettings) => Promise<void>
  onCancel: () => void
}

export function NewTracker({ onCreate, onCancel }: NewTrackerProps): React.JSX.Element {
  const [name, setName] = useState('')
  const [unit, setUnit] = useState('')
  const [better, setBetter] = useState<Better>('up')
  const [goal, setGoal] = useState('')
  const [error, setError] = useState<string | null>(null)
  const goalValue = readValue(goal, isTime(unit))
  const goalBad = goalProblem(goal, unit)
  return (
    <form
      className="greenhouse-planting"
      onSubmit={async (event) => {
        event.preventDefault()
        try {
          await onCreate(name, {
            unit,
            better,
            ...(goalValue !== undefined && { goal: goalValue })
          })
        } catch (caught) {
          setError(messageOf(caught))
        }
      }}
      onKeyDown={(event) => event.key === 'Escape' && onCancel()}
    >
      <input
        className="plant-name"
        value={name}
        onChange={(event) => {
          setName(event.target.value)
          setError(null)
        }}
        placeholder="What are you tracking? (Weight, Sleep, Pages read…)"
        aria-label="Tracker name"
        autoFocus
      />
      <SettingsFields
        unit={unit}
        better={better}
        goal={goal}
        onUnit={setUnit}
        onBetter={setBetter}
        onGoal={setGoal}
      />
      {goalBad && <p className="plant-error">{goalBad}</p>}
      {error && <p className="plant-error">{error}</p>}
      <div className="greenhouse-planting-buttons">
        <button type="button" className="plant-kind" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="plant-submit" disabled={!name.trim() || goalBad !== null}>
          Start tracking
        </button>
      </div>
    </form>
  )
}

// How far back the details' vine reaches.
const RANGES = [
  { label: 'Week', days: 7 },
  { label: 'Month', days: 30 },
  { label: 'Year', days: 365 },
  { label: 'All', days: 0 }
]

interface TrackerDetailsProps {
  tracker: Tracker
  day: Day
  leaves: LeafStyle
  onLog: (day: Day, value: number) => void
  onRemove: (day: Day) => void
  onSettings: (settings: TrackerSettings) => void
  onOpenNote: () => void
  // Throws the tracker away (to the Recycle Bin), once confirmed.
  onDelete: () => void
  onClose: () => void
}

// A tracker up close: the vine over a week, month, year or all time; the lowest,
// highest and average; logging any day (a missed one, say); its settings; every
// entry, to correct or take out; and, tucked away, deleting it.
export function TrackerDetails(props: TrackerDetailsProps): React.JSX.Element {
  const { tracker, day, leaves, onLog, onRemove, onSettings, onOpenNote, onDelete, onClose } = props
  const [range, setRange] = useState(1)
  // Asking "are you sure?" about deleting it.
  const [deleting, setDeleting] = useState(false)
  const [logDay, setLogDay] = useState(day)
  const [unit, setUnit] = useState(tracker.unit)
  const [better, setBetter] = useState(tracker.better)
  const [goal, setGoal] = useState(
    tracker.goal === undefined
      ? ''
      : tracker.time
        ? formatTime(tracker.goal)
        : formatNumber(tracker.goal)
  )
  const goalValue = readValue(goal, isTime(unit))
  const goalBad = goalProblem(goal, unit)
  const changed =
    unit.trim() !== tracker.unit || better !== tracker.better || goalValue !== tracker.goal

  // Escape closes it, wherever the focus is (only the "are you sure?" over it, if
  // that's showing).
  useEffect(() => {
    if (deleting) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, deleting])

  const first = tracker.entries[0]?.day ?? day
  const from = RANGES[range].days ? addDays(day, -(RANGES[range].days - 1)) : first
  const shown = since(tracker.entries, from)
  const stats = summary(shown)
  const latest = tracker.entries.at(-1)
  const onLogDay = tracker.entries.find((entry) => entry.day === logDay)?.value

  return (
    <div
      className="settings-backdrop"
      onPointerDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="habit-details tracker-details" role="dialog" aria-label={tracker.name}>
        <header className="habit-details-header">
          <div>
            <h2>{tracker.name}</h2>
            <p>
              {latest
                ? `${showValue(latest.value, tracker)} on ${shortDate(latest.day)}`
                : 'Nothing logged yet'}
            </p>
            <p className="tracker-detail">
              <Change tracker={tracker} />
              {goalText(tracker) && <span className="tracker-goal-text">{goalText(tracker)}</span>}
            </p>
          </div>
          <button className="nav-button" onClick={onClose} aria-label="Close" autoFocus>
            ✕
          </button>
        </header>

        <div className="tracker-ranges" role="tablist" aria-label="How far back">
          {RANGES.map((option, i) => (
            <button
              key={option.label}
              role="tab"
              aria-selected={range === i}
              className={range === i ? 'selected' : undefined}
              onClick={() => setRange(i)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <TrackerVine
          entries={shown}
          from={from}
          to={day}
          goal={tracker.goal}
          better={tracker.better}
          reached={reached(tracker)}
          format={(value) => showValue(value, tracker)}
          leaves={leaves}
          width={640}
          height={260}
          axes
        />
        {stats && (
          <dl className="tracker-stats">
            <div>
              <dt>Lowest</dt>
              <dd>{showValue(stats.low, tracker)}</dd>
            </div>
            <div>
              <dt>Highest</dt>
              <dd>{showValue(stats.high, tracker)}</dd>
            </div>
            <div>
              <dt>Average</dt>
              <dd>{showValue(stats.average, tracker)}</dd>
            </div>
          </dl>
        )}

        <h3>Log a day</h3>
        <div className="tracker-log-day">
          <input
            type="date"
            value={logDay}
            max={day}
            onChange={(event) => event.target.value && setLogDay(event.target.value)}
            aria-label="Day"
          />
          <LogNumber
            key={logDay}
            tracker={tracker}
            current={onLogDay}
            onLog={(value) => onLog(logDay, value)}
          />
        </div>

        <h3>Settings</h3>
        <SettingsFields
          unit={unit}
          better={better}
          goal={goal}
          onUnit={setUnit}
          onBetter={setBetter}
          onGoal={setGoal}
        />
        {goalBad && <p className="plant-error">{goalBad}</p>}

        {tracker.entries.length > 0 && (
          <>
            <h3>Every day logged</h3>
            <ul className="tracker-entries">
              {[...tracker.entries].reverse().map((entry) => (
                <li key={entry.day}>
                  <span>{shortDate(entry.day)}</span>
                  <input
                    inputMode={tracker.time ? 'text' : 'decimal'}
                    defaultValue={
                      tracker.time ? writeValue(entry.value, true) : formatNumber(entry.value)
                    }
                    aria-label={`${shortDate(entry.day)}${tracker.unit && !tracker.time ? ` in ${tracker.unit}` : ''}`}
                    title={tracker.time ? 'Hours:minutes, or like 2h 30m' : undefined}
                    onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
                    onBlur={(event) => {
                      const value = readValue(event.target.value, tracker.time)
                      if (value === undefined) {
                        event.target.value = tracker.time
                          ? writeValue(entry.value, true)
                          : formatNumber(entry.value)
                      } else if (value !== entry.value) onLog(entry.day, value)
                    }}
                  />
                  <span className="tracker-entry-unit">{tracker.time ? '' : tracker.unit}</span>
                  <button
                    className="tracker-remove"
                    onClick={() => onRemove(entry.day)}
                    aria-label={`Take out ${shortDate(entry.day)}`}
                    title="Take this day out"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        <footer className="greenhouse-planting-buttons">
          {/* Off to one side, and asked about first: it's rare, and takes every day
              logged with it. */}
          <button className="dialog-button danger tracker-delete" onClick={() => setDeleting(true)}>
            Delete tracker
          </button>
          <button className="plant-kind" onClick={onOpenNote}>
            Open its note
          </button>
          <button
            className="plant-submit"
            disabled={!changed || goalBad !== null}
            onClick={() =>
              onSettings({
                unit,
                better,
                ...(goalValue !== undefined && { goal: goalValue })
              })
            }
          >
            Save settings
          </button>
        </footer>
      </div>

      {deleting && (
        <ConfirmDialog
          title={`Delete “${tracker.name}”?`}
          message={`${
            tracker.entries.length === 0
              ? 'Nothing has been logged in it yet.'
              : `It has ${tracker.entries.length} ${tracker.entries.length === 1 ? 'day' : 'days'} logged.`
          } Its note goes to the Recycle Bin, so you can restore it from there later.`}
          confirm="Move to Recycle Bin"
          onCancel={() => setDeleting(false)}
          onConfirm={onDelete}
        />
      )}
    </div>
  )
}
