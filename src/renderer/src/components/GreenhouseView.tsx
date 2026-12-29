import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { FoundTask, TreeNode } from '../../../shared/types'
import { messageOf } from '../errors'
import { useFlip } from '../flip'
import {
  addDays,
  daysBetween,
  dayNumber,
  monthName,
  shortDate,
  today as todayIs,
  weekday,
  type Day
} from '../greenhouse/dates'
import {
  calendarStart,
  GREENHOUSE,
  habitFile,
  habitState,
  parseHabit,
  unwater,
  water,
  withPlant,
  withSchedule,
  type Habit,
  type HabitState
} from '../greenhouse/habits'
import {
  completeLine,
  dueDay,
  newTaskLine,
  parseTask,
  taskFields,
  uncompleteAt,
  withFields,
  type TaskFields
} from '../greenhouse/recurring'
import { describeSchedule, type Schedule } from '../greenhouse/schedule'
import {
  isTracker,
  parseTracker,
  trackerFile,
  withEntry,
  withoutEntry,
  withSettings
} from '../greenhouse/trackers'
import { themeLeaves, themePlants, type Plant } from '../plants'
import { useCalendar } from '../calendar/useCalendar'
import CalendarWidget from './CalendarWidget'
import HabitPlant from './HabitPlant'
import SchedulePicker from './SchedulePicker'
import TaskEditor from './TaskEditor'
import Trellis, { NewTracker, TrackerDetails } from './Trellis'

// Where tasks added in the greenhouse go, unless another note is picked.
const TASKS_NOTE = 'Tasks.md'

// The greenhouse: where habits grow (habits.ts), and the list of what needs doing
// today, habits and recurring tasks from every note (recurring.ts) alike.

interface GreenhouseViewProps {
  // The whole garden, to find the habits in the Greenhouse folder.
  tree: TreeNode[]
  // Opens a note (a habit's, or the one a task is in).
  onOpen: (path: string) => void
  // After a habit's planted: the garden's contents have changed.
  onPlanted: () => Promise<void>
  onOpenCalendar: () => void
}

const STAGE_NAMES = ['Sprout', 'Seedling', 'Young plant', 'Grown', 'Flowering']
// How many weeks a habit's calendar shows, at least.
const CALENDAR_WEEKS = 18
// Tasks due within this many days show under "Coming up".
const COMING_UP_DAYS = 7
// How long a task just ticked waits to be struck through: until it's glided to its
// place among the done ones (flip.ts: GLIDE).
const STRIKE_DELAY = 380

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`

// "today", "tomorrow", "in 3 days", or the date.
function when(day: Day, on: Day): string {
  const days = daysBetween(on, day)
  if (days === 0) return 'today'
  if (days === 1) return 'tomorrow'
  if (days > 1 && days < 7) return `in ${days} days`
  return shortDate(day)
}

function streakText(state: HabitState): string {
  if (state.streak === 0) return ''
  if (state.streakUnit === 'day') return `${plural(state.streak, 'day')} in a row`
  if (state.streakUnit === 'week') return `${plural(state.streak, 'week')} in a row`
  return `${state.streak} in a row`
}

function statusText(state: HabitState, on: Day): string {
  if (state.wateredToday) return 'Watered today'
  if (state.thirst > 0) {
    return `Thirsty: missed ${state.thirst === 3 ? '3+' : state.thirst}`
  }
  if (state.thisWeek && state.due)
    return `${state.thisWeek.done} of ${state.thisWeek.aim} this week`
  if (state.due) return 'Due today'
  return state.nextDue ? `Next ${when(state.nextDue, on)}` : ''
}

// A task line found in a note, read.
interface TaskItem {
  found: FoundTask
  title: string
  due: Day
  repeat?: string
  // Ticked off (today).
  done?: boolean
}

// Each task with a key made of its note and title (and which one of that name it
// is, for tasks that share one).
function taskKeys(tasks: TaskItem[]): { task: TaskItem; key: string }[] {
  const seen = new Map<string, number>()
  return tasks.map((task) => {
    const base = `${task.found.path}\n${task.title}`
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    return { task, key: `${base}\n${n}` }
  })
}

function GreenhouseView({
  tree,
  onOpen,
  onPlanted,
  onOpenCalendar
}: GreenhouseViewProps): React.JSX.Element {
  const [day, setDay] = useState(todayIs)
  const calendar = useCalendar(tree)
  // Each habit note's text, by path.
  const [texts, setTexts] = useState<Record<string, string>>({})
  const [found, setFound] = useState<FoundTask[]>([])
  const [planting, setPlanting] = useState(false)
  const [startingTracker, setStartingTracker] = useState(false)
  // The habit or tracker whose details are open.
  const [open, setOpen] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  // The task dialog: adding one, or changing one from the list.
  const [taskDialog, setTaskDialog] = useState<
    { kind: 'new' } | { kind: 'edit'; task: TaskItem } | null
  >(null)
  // The habit just watered, for a moment, so its plant can perk up.
  const [justWatered, setJustWatered] = useState<string | null>(null)
  // The keys (taskKeys) of tasks just ticked, until their notes are saved.
  const [ticking, setTicking] = useState<ReadonlySet<string>>(new Set())
  const taskLists = useRef<HTMLDivElement>(null)
  useFlip(taskLists)

  useEffect(() => {
    if (!justWatered) return
    const timer = setTimeout(() => setJustWatered(null), 800)
    return () => clearTimeout(timer)
  }, [justWatered])

  // Midnight moves everything on a day.
  useEffect(() => {
    const timer = setInterval(() => setDay(todayIs()), 60_000)
    return () => clearInterval(timer)
  }, [])

  const paths = useMemo(() => {
    const folder = tree.find((node) => node.kind === 'folder' && node.path === GREENHOUSE)
    return (folder?.children ?? []).filter((node) => node.kind === 'note').map((node) => node.path)
  }, [tree])

  useEffect(() => {
    let live = true
    Promise.all(paths.map(async (path) => [path, await window.api.readFile(path)] as const))
      .then((read) => live && setTexts(Object.fromEntries(read)))
      .catch(console.error)
    return () => {
      live = false
    }
  }, [paths])

  const loadTasks = (): Promise<void> => window.api.findTasks().then(setFound).catch(console.error)
  useEffect(() => {
    window.api.findTasks().then(setFound).catch(console.error)
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  // The Greenhouse's notes are habits, and trackers (those that say so).
  const read = paths.filter((path) => texts[path] !== undefined)
  const habits = read
    .filter((path) => !isTracker(texts[path]))
    .map((path) => parseHabit(path, texts[path]))
  const trackers = read
    .filter((path) => isTracker(texts[path]))
    .map((path) => parseTracker(path, texts[path]))
  const states = new Map(habits.map((habit) => [habit.path, habitState(habit, day)]))
  // The theme's plants, and what grows on its vines. Read each time, so changing
  // theme (which redraws the app) changes them.
  const plants = themePlants()
  const leaves = themeLeaves()
  const loggedToday = trackers.filter((tracker) => tracker.entries.at(-1)?.day === day).length
  const openTracker = trackers.find((tracker) => tracker.path === open)

  // Saves a habit or tracker note's new text (after watering or logging, or new
  // settings).
  const save = (path: string, text: string): void => {
    setTexts((current) => ({ ...current, [path]: text }))
    window.api.writeFile(path, text).catch((error) => setNotice(messageOf(error)))
  }

  // Waters `habit` on `on`, or takes it back if it was.
  const toggle = (habit: Habit, on: Day): void => {
    const text = texts[habit.path]
    if (!habit.days.includes(on)) {
      save(habit.path, water(text, on))
      if (on === day) setJustWatered(habit.path)
      return
    }
    const result = unwater(text, on)
    if (result.kept) {
      setNotice(`${shortDate(on)} has a note written by it, so it's kept. Edit it in the note.`)
    }
    if (result.text !== text) save(habit.path, result.text)
  }

  const tasks = found
    .flatMap((item): TaskItem[] => {
      const task = parseTask(item.text)
      const due = task && !task.checked && dueDay(task, day)
      if (!task || !due) return []
      return [
        { found: item, title: task.title, due, ...(task.repeat && { repeat: task.repeat.written }) }
      ]
    })
    .sort((a, b) => a.due.localeCompare(b.due))
  const dueTasks = tasks.filter((task) => task.due <= day)
  // Ticked off today: they stay on today's list, ticked, until tomorrow.
  const doneToday = found.flatMap((item): TaskItem[] => {
    const task = parseTask(item.text)
    if (!task?.checked || task.done !== day) return []
    return [
      {
        found: item,
        title: task.title,
        due: task.due ?? day,
        ...(task.repeat && { repeat: task.repeat.written }),
        done: true
      }
    ]
  })
  const comingUp = tasks.filter(
    (task) => task.due > day && daysBetween(day, task.due) <= COMING_UP_DAYS
  )

  // Changes the lines of a task's note with `change`, given the lines and where the
  // task is among them.
  const changeNote = async (
    task: TaskItem,
    change: (lines: string[], at: number) => string[]
  ): Promise<void> => {
    try {
      const text = await window.api.readFile(task.found.path)
      const eol = text.includes('\r\n') ? '\r\n' : '\n'
      const lines = text.split(/\r?\n/)
      // Where it is now, in case the note's changed since it was found.
      const at =
        lines[task.found.line] === task.found.text
          ? task.found.line
          : lines.indexOf(task.found.text)
      const changed = at >= 0 ? change(lines, at) : lines
      if (changed !== lines) await window.api.writeFile(task.found.path, changed.join(eol))
    } catch (error) {
      setNotice(messageOf(error))
    }
    await loadTasks()
  }

  // Changes a task's line in its note into `change`'s lines (none to remove it).
  const changeTask = (task: TaskItem, change: (line: string) => string[] | null): Promise<void> =>
    changeNote(task, (lines, at) => {
      const replaced = change(lines[at])
      return replaced ? [...lines.slice(0, at), ...replaced, ...lines.slice(at + 1)] : lines
    })

  // Ticks a task off in its note (a recurring one gets its next one added), or
  // unticks one ticked off today (taking that next one out again).
  // A task being ticked shows ticked, and glides down among the done ones, straight
  // away, while its note is saved.
  const complete = async (task: TaskItem, key: string): Promise<void> => {
    if (task.done) return changeNote(task, uncompleteAt)
    if (ticking.has(key)) return
    setTicking((current) => new Set(current).add(key))
    await changeTask(task, (line) => completeLine(line, day))
    setTicking((current) => {
      const rest = new Set(current)
      rest.delete(key)
      return rest
    })
  }

  // Keys for the task rows that stay with a task through being ticked off, and
  // from one list to another, so its row glides rather than jumps (flip.ts). Done
  // ones are counted first: the ticked row is the one that moves.
  // One being ticked counts as done already.
  const keyed = taskKeys([...doneToday, ...dueTasks, ...comingUp])
  const isDone = ({ task, key }: { task: TaskItem; key: string }): boolean =>
    !!task.done || ticking.has(key)
  const today = keyed
    .filter((row) => row.task.due <= day || isDone(row))
    .sort((a, b) => Number(isDone(a)) - Number(isDone(b)))
  const upcoming = keyed.filter((row) => !isDone(row) && row.task.due > day)

  // The notes a new task could go in: a "Tasks" note first (made if need be),
  // then every other note, apart from the habits.
  const notes = useMemo(() => {
    const all: { path: string; label: string }[] = []
    const walk = (nodes: TreeNode[]): void => {
      for (const node of nodes) {
        if (node.kind === 'folder' && node.path !== GREENHOUSE) walk(node.children ?? [])
        if (node.kind === 'note' && node.path !== TASKS_NOTE) {
          all.push({ path: node.path, label: node.path.replace(/\.md$/i, '') })
        }
      }
    }
    walk(tree)
    const hasTasks = tree.some((node) => node.path === TASKS_NOTE)
    return [{ path: TASKS_NOTE, label: hasTasks ? 'Tasks' : 'Tasks (a new note)' }, ...all]
  }, [tree])

  // Adds a new task to the end of `note`, making the Tasks note if it's that.
  const addTask = async (fields: TaskFields, note: string): Promise<void> => {
    try {
      const made = note === TASKS_NOTE && !tree.some((node) => node.path === TASKS_NOTE)
      if (made) await window.api.plant('', 'note', 'Tasks')
      const text = await window.api.readFile(note)
      const eol = text.includes('\r\n') ? '\r\n' : '\n'
      const kept = text.replace(/\s+$/, '')
      // Under the last line, or a blank line after a heading or paragraph.
      const lastLine = kept.split(/\r?\n/).pop() ?? ''
      const gap = kept === '' ? '' : parseTask(lastLine) ? eol : eol + eol
      await window.api.writeFile(note, kept + gap + newTaskLine(fields) + eol)
      if (made) await onPlanted()
    } catch (error) {
      setNotice(messageOf(error))
    }
    loadTasks()
  }

  const todayHabits = habits.filter((habit) => {
    const state = states.get(habit.path)!
    return state.due || state.wateredToday
  })
  const watered = todayHabits.filter((habit) => states.get(habit.path)!.wateredToday).length
  const opened = habits.find((habit) => habit.path === open)

  return (
    <div className="greenhouse">
      <header className="greenhouse-header">
        <div>
          <h1>Greenhouse</h1>
          <p className="greenhouse-summary">
            {habits.length === 0
              ? 'Nothing growing yet.'
              : todayHabits.length === 0
                ? 'Nothing needs watering today.'
                : watered === todayHabits.length
                  ? 'Everything watered today.'
                  : `${watered} of ${todayHabits.length} watered today.`}
            {dueTasks.length > 0 && ` ${plural(dueTasks.length, 'task')} to do.`}
            {trackers.length > 0 && ` ${loggedToday} of ${trackers.length} logged today.`}
          </p>
        </div>
        <div className="greenhouse-header-buttons">
          <button className="greenhouse-add-task" onClick={() => setTaskDialog({ kind: 'new' })}>
            + Add task
          </button>
          <button className="greenhouse-add-task" onClick={() => setStartingTracker(true)}>
            + Track something
          </button>
          <button className="greenhouse-plant" onClick={() => setPlanting(true)}>
            + Plant a habit
          </button>
        </div>
      </header>

      {taskDialog?.kind === 'new' && (
        <TaskEditor
          heading="New task"
          initial={{ title: '', due: day }}
          notes={notes}
          onSave={(fields, note) => {
            setTaskDialog(null)
            addTask(fields, note ?? TASKS_NOTE)
          }}
          onClose={() => setTaskDialog(null)}
        />
      )}
      {taskDialog?.kind === 'edit' && (
        <TaskEditor
          heading="Edit task"
          initial={taskFields(taskDialog.task.found.text) ?? { title: taskDialog.task.title }}
          onSave={(fields) => {
            setTaskDialog(null)
            changeTask(taskDialog.task, (line) => [withFields(line, fields)])
          }}
          onDelete={() => {
            setTaskDialog(null)
            changeTask(taskDialog.task, () => [])
          }}
          onClose={() => setTaskDialog(null)}
        />
      )}

      {planting && (
        <PlantHabit
          onCancel={() => setPlanting(false)}
          onPlant={async (name, schedule) => {
            // The Greenhouse folder is made the first time.
            if (!tree.some((node) => node.path === GREENHOUSE)) {
              await window.api.plant('', 'folder', GREENHOUSE).catch(() => {})
            }
            const path = await window.api.plant(GREENHOUSE, 'note', name)
            await window.api.writeFile(path, habitFile(name.trim(), schedule))
            setPlanting(false)
            await onPlanted()
          }}
        />
      )}

      {startingTracker && (
        <NewTracker
          onCancel={() => setStartingTracker(false)}
          onCreate={async (name, settings) => {
            if (!tree.some((node) => node.path === GREENHOUSE)) {
              await window.api.plant('', 'folder', GREENHOUSE).catch(() => {})
            }
            const path = await window.api.plant(GREENHOUSE, 'note', name)
            await window.api.writeFile(path, trackerFile(name.trim(), settings))
            setStartingTracker(false)
            await onPlanted()
          }}
        />
      )}

      {/* The habits and the trellis, with what's to do beside them. */}
      <div className="greenhouse-columns">
        <div className="greenhouse-main">
          {habits.length > 0 && (
            <section className="greenhouse-section greenhouse-habits">
              <h2>Habits</h2>
              <div className="greenhouse-bench">
                {habits.map((habit) => {
                  const state = states.get(habit.path)!
                  return (
                    <article
                      key={habit.path}
                      className={[
                        'habit-pot',
                        state.due && 'due',
                        state.thirst > 0 && 'thirsty',
                        justWatered === habit.path && 'just-watered'
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    >
                      <button
                        className="habit-pot-plant"
                        aria-label={
                          state.wateredToday
                            ? `Watered ${habit.name} today: undo`
                            : `Water ${habit.name}`
                        }
                        title={state.wateredToday ? 'Watered today (tap to undo)' : 'Water it'}
                        onClick={() => toggle(habit, day)}
                      >
                        <HabitPlant
                          plant={plants[habit.plant]}
                          stage={state.stage}
                          thirst={state.thirst}
                          wateredToday={state.wateredToday}
                        />
                      </button>
                      <button className="habit-pot-name" onClick={() => setOpen(habit.path)}>
                        {habit.name}
                      </button>
                      <p className="habit-pot-status">{statusText(state, day)}</p>
                      <p className="habit-pot-streak">
                        {streakText(state) || describeSchedule(habit.schedule)}
                      </p>
                      <button
                        className="habit-water"
                        role="checkbox"
                        aria-checked={state.wateredToday}
                        onClick={() => toggle(habit, day)}
                      >
                        {state.wateredToday ? 'Watered' : 'Water'}
                      </button>
                    </article>
                  )
                })}
              </div>
            </section>
          )}

          {trackers.length > 0 && (
            <Trellis
              trackers={trackers}
              day={day}
              leaves={leaves}
              onLog={(tracker, on, value) =>
                save(tracker.path, withEntry(texts[tracker.path], on, value, tracker.time))
              }
              onOpen={(tracker) => setOpen(tracker.path)}
            />
          )}
        </div>

        {/* What's on today (the calendar), and what's to do. */}
        <div className="greenhouse-tasks" ref={taskLists}>
          <CalendarWidget
            events={calendar.events}
            chosen={calendar.chosen}
            day={day}
            onOpen={onOpenCalendar}
          />
          {today.length > 0 && (
            <section className="greenhouse-section">
              <h2>To do today</h2>
              <ul className="greenhouse-list">
                {today.map(({ task, key }) => (
                  <TaskRow
                    key={key}
                    flip={key}
                    task={task}
                    on={day}
                    ticking={ticking.has(key)}
                    onComplete={(ticked) => complete(ticked, key)}
                    onEdit={(edited) => setTaskDialog({ kind: 'edit', task: edited })}
                    onOpen={onOpen}
                  />
                ))}
              </ul>
            </section>
          )}

          {upcoming.length > 0 && (
            <section className="greenhouse-section">
              <h2>Coming up</h2>
              <ul className="greenhouse-list">
                {upcoming.map(({ task, key }) => (
                  <TaskRow
                    key={key}
                    flip={key}
                    task={task}
                    on={day}
                    ticking={ticking.has(key)}
                    onComplete={(ticked) => complete(ticked, key)}
                    onEdit={(edited) => setTaskDialog({ kind: 'edit', task: edited })}
                    onOpen={onOpen}
                  />
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>

      {habits.length === 0 && trackers.length === 0 && !planting && !startingTracker && (
        <p className="greenhouse-empty">
          Habits grow here. Plant one, water it each time you do it, and watch it grow.
          <br />
          Track a number every day, like your weight or your sleep, and watch it climb its trellis.
          <br />
          Tasks with a date show up here too: add one here, or give any to-do in a note a date.
        </p>
      )}

      {openTracker && (
        <TrackerDetails
          key={openTracker.path}
          tracker={openTracker}
          day={day}
          leaves={leaves}
          onLog={(on, value) =>
            save(openTracker.path, withEntry(texts[openTracker.path], on, value, openTracker.time))
          }
          onRemove={(on) => save(openTracker.path, withoutEntry(texts[openTracker.path], on))}
          onSettings={(settings) =>
            save(openTracker.path, withSettings(texts[openTracker.path], settings))
          }
          onOpenNote={() => onOpen(openTracker.path)}
          onDelete={async () => {
            setOpen(null)
            try {
              await window.api.trash(openTracker.path)
            } catch (error) {
              setNotice(messageOf(error))
            }
            await onPlanted()
          }}
          onClose={() => setOpen(null)}
        />
      )}

      {opened && (
        <HabitDetails
          habit={opened}
          state={states.get(opened.path)!}
          on={day}
          onToggle={(on) => toggle(opened, on)}
          onSchedule={(schedule) => save(opened.path, withSchedule(texts[opened.path], schedule))}
          plants={plants}
          onPlant={(slot) => save(opened.path, withPlant(texts[opened.path], slot))}
          onOpenNote={() => onOpen(opened.path)}
          onClose={() => setOpen(null)}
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

interface TaskRowProps {
  task: TaskItem
  // Its key for gliding about (flip.ts).
  flip: string
  on: Day
  // Just ticked, and not saved yet: it shows ticked already.
  ticking: boolean
  onComplete: (task: TaskItem) => void
  // Opens the task dialog to change it.
  onEdit: (task: TaskItem) => void
  onOpen: (path: string) => void
}

function TaskRow({
  task,
  flip,
  on,
  ticking,
  onComplete,
  onEdit,
  onOpen
}: TaskRowProps): React.JSX.Element {
  const done = !!task.done || ticking
  const late = done ? 0 : daysBetween(task.due, on)

  // Once it's ticked, the title greys and is struck through, after it's glided to
  // its place among the done ones. Animated here rather than by a CSS transition,
  // which would be lost when the row is moved. A row that's new but was just
  // ticked (from "Coming up") counts as just done too.
  const name = useRef<HTMLButtonElement>(null)
  const wasDone = useRef(done && !ticking)
  useLayoutEffect(() => {
    const button = name.current
    const title = button?.firstElementChild
    const justDone = done && !wasDone.current
    wasDone.current = done
    if (!justDone || !button || !title) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const after = { delay: STRIKE_DELAY, fill: 'backwards' as const, easing: 'ease-out' }
    // From the colour of a task not done (the row's).
    const color = getComputedStyle(button.parentElement ?? button).color
    button.animate([{ color }, {}], { ...after, duration: 250 })
    title.animate([{ backgroundSize: '0 1.5px' }, { backgroundSize: '100% 1.5px' }], {
      ...after,
      duration: 300
    })
  }, [done])

  const note = (task.found.path.split('/').pop() ?? '').replace(/\.md$/i, '')
  return (
    <li data-flip={flip} className={done ? 'done' : late > 0 ? 'late' : undefined}>
      <button
        className="greenhouse-check"
        role="checkbox"
        aria-checked={done}
        aria-label={`Done: ${task.title}`}
        title={task.done ? 'Not done after all' : undefined}
        onClick={() => onComplete(task)}
      />
      {/* Always a button, even once done, so the strike-through can draw itself
          across the same element. */}
      <button
        ref={name}
        className="greenhouse-item-name"
        title={done ? undefined : 'Change the date or how often it repeats'}
        tabIndex={done ? -1 : undefined}
        onClick={done ? undefined : () => onEdit(task)}
      >
        <span className="greenhouse-item-title">{task.title || '(untitled task)'}</span>
      </button>
      <span className="greenhouse-item-detail">
        {done ? 'Done today' : late > 0 ? `${plural(late, 'day')} late` : when(task.due, on)}
        {task.repeat && ` · ↻ ${task.repeat}`}
        {' · '}
        <button className="greenhouse-note-link" onClick={() => onOpen(task.found.path)}>
          {note}
        </button>
      </span>
    </li>
  )
}

interface PlantHabitProps {
  onPlant: (name: string, schedule: Schedule) => Promise<void>
  onCancel: () => void
}

function PlantHabit({ onPlant, onCancel }: PlantHabitProps): React.JSX.Element {
  const [name, setName] = useState('')
  const [schedule, setSchedule] = useState<Schedule>({ kind: 'interval', unit: 'day', every: 1 })
  const [error, setError] = useState<string | null>(null)

  return (
    <form
      className="greenhouse-planting"
      onSubmit={async (event) => {
        event.preventDefault()
        try {
          await onPlant(name, schedule)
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
        placeholder="What's the habit? (Stretch, Read, Practise piano…)"
        aria-label="Habit name"
        autoFocus
      />
      <SchedulePicker value={schedule} onChange={(next) => next && setSchedule(next)} />
      {error && <p className="plant-error">{error}</p>}
      <div className="greenhouse-planting-buttons">
        <button type="button" className="plant-kind" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="plant-submit" disabled={!name.trim()}>
          Plant
        </button>
      </div>
    </form>
  )
}

interface HabitDetailsProps {
  habit: Habit
  state: HabitState
  on: Day
  onToggle: (day: Day) => void
  onSchedule: (schedule: Schedule) => void
  // The theme's plants, to pick from.
  plants: Plant[]
  onPlant: (slot: number) => void
  onOpenNote: () => void
  onClose: () => void
}

// A habit up close: how it's doing, its calendar (tap a day to fill it in or take
// it back), and its schedule.
function HabitDetails(props: HabitDetailsProps): React.JSX.Element {
  const { habit, state, on, onToggle, onSchedule, plants, onPlant, onOpenNote, onClose } = props
  const [schedule, setSchedule] = useState(habit.schedule)
  const changed = describeSchedule(schedule) !== describeSchedule(habit.schedule)
  const start = calendarStart(habit, on, CALENDAR_WEEKS)
  const weeks = Math.floor(daysBetween(start, on) / 7) + 1
  const done = new Set(habit.days)
  // Escape closes it, wherever the focus is.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  // The newest weeks are at the right: start scrolled there.
  const calendar = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (calendar.current) calendar.current.scrollLeft = calendar.current.scrollWidth
  }, [])
  const scheduledOn = (day: Day): boolean =>
    habit.schedule.kind !== 'weekdays' || habit.schedule.days.includes(weekday(day))

  return (
    <div
      className="settings-backdrop"
      onPointerDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="habit-details" role="dialog" aria-label={habit.name}>
        <header className="habit-details-header">
          <HabitPlant
            plant={plants[habit.plant]}
            stage={state.stage}
            thirst={state.thirst}
            wateredToday={state.wateredToday}
          />
          <div>
            <h2>{habit.name}</h2>
            <p>
              {STAGE_NAMES[state.stage]} · watered {plural(state.total, 'time')}
              {state.streak > 0 && ` · ${streakText(state)}`}
            </p>
            <p>{statusText(state, on)}</p>
          </div>
          <button className="nav-button" onClick={onClose} aria-label="Close" autoFocus>
            ✕
          </button>
        </header>

        <div
          ref={calendar}
          className="habit-calendar"
          style={{ '--weeks': weeks } as React.CSSProperties}
        >
          {/* Which row is which day, kept in view as the weeks scroll. */}
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((label, row) => (
            <span
              key={row}
              className="habit-calendar-label"
              style={{ gridRow: row + 2, gridColumn: 1 }}
            >
              {label}
            </span>
          ))}
          {/* The month, over the week each one starts in (and the first week, unless a
              month starts in the very next one, where the two names would crowd). */}
          {Array.from({ length: weeks }, (_, week) => {
            const firstOfMonth = (w: number): Day | undefined =>
              Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d)).find((day) =>
                day.endsWith('-01')
              )
            const monday = addDays(start, week * 7)
            const label = week === 0 && !firstOfMonth(1) ? monday : firstOfMonth(week)
            return (
              label && (
                <span
                  key={monday}
                  className="habit-calendar-month"
                  style={{ gridRow: 1, gridColumn: week + 2 }}
                >
                  {monthName(label)}
                </span>
              )
            )
          })}
          {Array.from({ length: weeks * 7 }, (_, i) => {
            // A week down each column, Monday at the top.
            const cell = addDays(start, i)
            const future = dayNumber(cell) > dayNumber(on)
            return (
              <button
                key={cell}
                className={[
                  'habit-day',
                  done.has(cell) && 'watered',
                  cell === on && 'today',
                  !scheduledOn(cell) && 'off'
                ]
                  .filter(Boolean)
                  .join(' ')}
                style={{ gridRow: (i % 7) + 2, gridColumn: Math.floor(i / 7) + 2 }}
                disabled={future}
                title={`${shortDate(cell)}${done.has(cell) ? ': watered' : ''}`}
                aria-label={`${shortDate(cell)}${done.has(cell) ? ', watered' : ''}`}
                onClick={() => onToggle(cell)}
              >
                {Number(cell.slice(8))}
              </button>
            )
          })}
        </div>
        <p className="habit-calendar-hint">Tap a day to fill it in, or to take it back.</p>

        <h3>Plant</h3>
        <div className="plant-picker" role="radiogroup" aria-label="What it grows as">
          {plants.map((plant, slot) => (
            <button
              key={plant.name}
              role="radio"
              aria-checked={habit.plant === slot}
              className={habit.plant === slot ? 'plant-choice selected' : 'plant-choice'}
              onClick={() => onPlant(slot)}
            >
              {/* Grown and healthy, so the kinds are easy to tell apart. */}
              <HabitPlant plant={plant} stage={3} thirst={0} wateredToday={false} />
              <span>{plant.name}</span>
            </button>
          ))}
        </div>

        <h3>How often</h3>
        <SchedulePicker value={schedule} onChange={(next) => next && setSchedule(next)} />
        {habit.unreadable && (
          <p className="schedule-reading unreadable">
            The note says “{habit.unreadable}”, which isn’t a schedule this app can read, so it’s
            treated as every day.
          </p>
        )}
        <div className="greenhouse-planting-buttons">
          <button className="plant-kind" onClick={onOpenNote}>
            Open its note
          </button>
          <button className="plant-submit" disabled={!changed} onClick={() => onSchedule(schedule)}>
            Save schedule
          </button>
        </div>
      </div>
    </div>
  )
}

export default GreenhouseView
