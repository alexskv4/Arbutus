import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { addDays, relativeDay, today, type Day } from '../greenhouse/dates'
import type { TaskFields } from '../greenhouse/recurring'
import { describeSchedule, type Schedule } from '../greenhouse/schedule'
import SchedulePicker from './SchedulePicker'

// The task dialog: what needs doing, when it's due, and whether it repeats. It
// writes the 🔁 and 📅 markers (recurring.ts) so nobody has to type them. Tasks
// with a date or a repeat show up in the greenhouse.

interface TaskEditorProps {
  heading: string
  initial: TaskFields
  // For a new task from the greenhouse: the notes it could go in, and the one picked.
  notes?: { path: string; label: string }[]
  initialNote?: string
  onSave: (fields: TaskFields, note?: string) => void
  onDelete?: () => void
  onClose: () => void
}

// What the task will do, in words.
function summary(due: Day | '', schedule: Schedule | null, whenDone: boolean): string {
  if (!due && !schedule) return "Without a date or a repeat, it won't show in the greenhouse."
  const first = due ? `Due ${relativeDay(due)}` : 'Due from today'
  if (!schedule) return `${first}.`
  const then = whenDone ? 'after you tick it off' : 'after that'
  return `${first}, then ${describeSchedule(schedule)} ${then}.`
}

function TaskEditor(props: TaskEditorProps): React.JSX.Element {
  const { heading, initial, notes, initialNote, onSave, onDelete, onClose } = props
  const [title, setTitle] = useState(initial.title)
  const [due, setDue] = useState<Day | ''>(initial.due ?? '')
  const [schedule, setSchedule] = useState<Schedule | null>(initial.repeat?.schedule ?? null)
  const [whenDone, setWhenDone] = useState(initial.repeat?.whenDone ?? false)
  const [note, setNote] = useState(initialNote ?? notes?.[0]?.path ?? '')

  // Escape closes it, wherever the focus is.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const quick: { label: string; day: Day | '' }[] = [
    { label: 'Today', day: today() },
    { label: 'Tomorrow', day: addDays(today(), 1) },
    { label: 'Next week', day: addDays(today(), 7) },
    { label: 'No date', day: '' }
  ]

  return createPortal(
    <div
      className="settings-backdrop"
      onPointerDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <form
        className="task-editor"
        role="dialog"
        aria-label={heading}
        onSubmit={(event) => {
          event.preventDefault()
          if (!title.trim()) return
          onSave(
            {
              title: title.trim(),
              ...(due && { due }),
              ...(schedule && { repeat: { schedule, whenDone } })
            },
            notes ? note : undefined
          )
        }}
      >
        <h2>{heading}</h2>
        <input
          className="plant-name task-editor-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="What needs doing?"
          aria-label="What needs doing"
          autoFocus
        />

        <div className="schedule-row">
          <span className="schedule-label">Due</span>
          <input
            type="date"
            className="schedule-select task-editor-date"
            value={due}
            onChange={(event) => setDue(event.target.value)}
            aria-label="Due date"
          />
        </div>
        <div className="schedule-row">
          <span className="schedule-label" />
          <span className="task-editor-quick">
            {quick.map((option) => (
              <button
                key={option.label}
                type="button"
                className={due === option.day ? 'quick-date selected' : 'quick-date'}
                onClick={() => setDue(option.day)}
              >
                {option.label}
              </button>
            ))}
          </span>
        </div>

        <SchedulePicker value={schedule} onChange={setSchedule} forTasks />
        {schedule && (
          <label className="schedule-row task-editor-when-done">
            <span className="schedule-label" />
            <input
              type="checkbox"
              checked={whenDone}
              onChange={(event) => setWhenDone(event.target.checked)}
            />
            <span>Count from when it’s ticked off, not from when it was due</span>
          </label>
        )}

        {notes && (
          <label className="schedule-row">
            <span className="schedule-label">In</span>
            <select
              className="schedule-select"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              aria-label="Which note it goes in"
            >
              {notes.map((option) => (
                <option key={option.path} value={option.path}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        )}

        <p className={due || schedule ? 'schedule-reading' : 'schedule-reading unreadable'}>
          {summary(due, schedule, whenDone)}
        </p>

        <div className="greenhouse-planting-buttons">
          {onDelete && (
            <button type="button" className="plant-kind task-editor-delete" onClick={onDelete}>
              Delete task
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

export default TaskEditor
