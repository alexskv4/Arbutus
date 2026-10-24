import { useId } from 'react'
import { WEEKDAY_NAMES, weekday, today } from '../greenhouse/dates'
import { describeSchedule, type Schedule } from '../greenhouse/schedule'

// Choosing how often a habit or task comes round: what kind of repeat, then the
// one thing that kind needs (which days, how many times, how many days apart).

type Repeat = 'none' | 'daily' | 'weekdays' | 'perWeek' | 'days' | 'weeks' | 'months'

const REPEATS: { value: Repeat; label: string }[] = [
  { value: 'none', label: "Doesn't repeat" },
  { value: 'daily', label: 'Every day' },
  { value: 'weekdays', label: 'On certain days' },
  { value: 'perWeek', label: 'A number of times a week' },
  { value: 'days', label: 'Every few days' },
  { value: 'weeks', label: 'Every few weeks' },
  { value: 'months', label: 'Every few months' }
]

// Monday first, as in the week.
const WEEK = [1, 2, 3, 4, 5, 6, 0]

function repeatOf(schedule: Schedule | null): Repeat {
  if (!schedule) return 'none'
  if (schedule.kind === 'weekdays') return 'weekdays'
  if (schedule.kind === 'perWeek') return 'perWeek'
  if (schedule.unit === 'day') return schedule.every === 1 ? 'daily' : 'days'
  return schedule.unit === 'week' ? 'weeks' : 'months'
}

// A sensible schedule to start from when switching to `repeat`.
function startingPoint(repeat: Repeat): Schedule | null {
  switch (repeat) {
    case 'none':
      return null
    case 'daily':
      return { kind: 'interval', unit: 'day', every: 1 }
    case 'weekdays':
      return { kind: 'weekdays', days: [weekday(today())] }
    case 'perWeek':
      return { kind: 'perWeek', times: 3 }
    case 'days':
      return { kind: 'interval', unit: 'day', every: 2 }
    case 'weeks':
      return { kind: 'interval', unit: 'week', every: 2 }
    case 'months':
      return { kind: 'interval', unit: 'month', every: 1 }
  }
}

interface StepperProps {
  value: number
  min: number
  max: number
  onChange: (value: number) => void
  label: string
}

// A number with − and + either side: easy to tap, and still typeable.
function Stepper({ value, min, max, onChange, label }: StepperProps): React.JSX.Element {
  const set = (n: number): void => onChange(Math.min(max, Math.max(min, Math.round(n) || min)))
  return (
    <span className="stepper">
      <button
        type="button"
        onClick={() => set(value - 1)}
        disabled={value <= min}
        aria-label="Fewer"
      >
        −
      </button>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(event) => set(Number(event.target.value))}
        aria-label={label}
      />
      <button
        type="button"
        onClick={() => set(value + 1)}
        disabled={value >= max}
        aria-label="More"
      >
        +
      </button>
    </span>
  )
}

interface SchedulePickerProps {
  // Null: doesn't repeat (only offered for tasks).
  value: Schedule | null
  onChange: (schedule: Schedule | null) => void
  // For a task: it can not repeat at all, and "N times a week" (any days) isn't
  // offered, as a task falls due on a day.
  forTasks?: boolean
}

function SchedulePicker({ value, onChange, forTasks }: SchedulePickerProps): React.JSX.Element {
  const id = useId()
  const repeat = repeatOf(value)
  const options = REPEATS.filter((option) =>
    forTasks ? option.value !== 'perWeek' || repeat === 'perWeek' : option.value !== 'none'
  )
  // How many days, weeks or months apart (a year shows as 12 months).
  const every =
    value?.kind !== 'interval' ? 1 : value.unit === 'year' ? value.every * 12 : value.every

  return (
    <div className="schedule-picker">
      <label className="schedule-row" htmlFor={id}>
        <span className="schedule-label">Repeats</span>
        <select
          id={id}
          className="schedule-select"
          value={repeat}
          onChange={(event) => onChange(startingPoint(event.target.value as Repeat))}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      {value?.kind === 'weekdays' && (
        <div className="schedule-row" role="group" aria-label="On these days">
          <span className="schedule-label">On</span>
          <span className="weekday-picker">
            {WEEK.map((day) => {
              const on = value.days.includes(day)
              return (
                <button
                  key={day}
                  type="button"
                  className={on ? 'weekday selected' : 'weekday'}
                  aria-pressed={on}
                  aria-label={WEEKDAY_NAMES[day]}
                  title={WEEKDAY_NAMES[day]}
                  // At least one day stays chosen.
                  disabled={on && value.days.length === 1}
                  onClick={() =>
                    onChange({
                      kind: 'weekdays',
                      days: on
                        ? value.days.filter((other) => other !== day)
                        : [...value.days, day].sort((a, b) => a - b)
                    })
                  }
                >
                  {WEEKDAY_NAMES[day][0]}
                </button>
              )
            })}
          </span>
        </div>
      )}

      {value?.kind === 'perWeek' && (
        <div className="schedule-row">
          <span className="schedule-label" />
          <Stepper
            value={value.times}
            min={1}
            max={6}
            label="Times a week"
            onChange={(times) => onChange({ kind: 'perWeek', times })}
          />
          <span>{value.times === 1 ? 'time' : 'times'} a week, any days</span>
        </div>
      )}

      {value?.kind === 'interval' && repeat !== 'daily' && (
        <div className="schedule-row">
          <span className="schedule-label">Every</span>
          <Stepper
            value={every}
            min={repeat === 'days' ? 2 : 1}
            max={repeat === 'days' ? 30 : 12}
            label={`How many ${repeat} apart`}
            onChange={(every) =>
              onChange({
                kind: 'interval',
                unit: repeat === 'days' ? 'day' : repeat === 'weeks' ? 'week' : 'month',
                every
              })
            }
          />
          <span>{every === 1 ? repeat.slice(0, -1) : repeat}</span>
        </div>
      )}

      {!forTasks && value && <p className="schedule-reading">Due {describeSchedule(value)}.</p>}
    </div>
  )
}

export default SchedulePicker
