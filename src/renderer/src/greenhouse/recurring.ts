// Recurring tasks: ordinary task-list lines in any note, marked the way the
// Obsidian Tasks plugin marks them, so they work there too:
//
//   - [ ] Pay rent 🔁 every month 📅 2026-11-01
//
// 🔁 says how often it comes round (schedule.ts; "when done" on the end counts from
// the day it's ticked off rather than the day it was due), 📅 when it's due. Ticking
// one off marks it done (✅ and the date) and puts the next one, due on its next
// date, on the line above.

import { weekday, type Day } from './dates'
import { describeSchedule, nextAfter, parseSchedule, type Schedule } from './schedule'

// The markers the Tasks plugin uses, which end a 🔁 rule.
const MARKERS = '🔁📅⏳🛫✅➕⏫🔼🔽🔺⏬❌🆔⛔'
const TASK = /^(\s*[-*+] \[)([ xX])(\]\s+)(.*)$/
const RULE = new RegExp(`🔁\\s*([^${MARKERS}]*)`, 'u')
const DUE = /📅\s*(\d{4}-\d{2}-\d{2})/u
const DONE = /\s*✅\s*\d{4}-\d{2}-\d{2}/u

export interface Task {
  checked: boolean
  // The text without its markers, for showing.
  title: string
  due?: Day
  repeat?: { schedule: Schedule; whenDone: boolean; written: string }
}

export function parseTask(line: string): Task | null {
  const match = TASK.exec(line)
  if (!match) return null
  const body = match[4]
  const rule = RULE.exec(body)?.[1].trim()
  const whenDone = !!rule && /\s+when done$/i.test(rule)
  const schedule = rule ? parseSchedule(rule.replace(/\s+when done$/i, '')) : null
  return {
    checked: match[2] !== ' ',
    title: body.replace(new RegExp(`[${MARKERS}]\\s*[^${MARKERS}]*`, 'gu'), '').trim(),
    due: DUE.exec(body)?.[1],
    repeat: schedule && rule ? { schedule, whenDone, written: rule } : undefined
  }
}

// The line ticked off on `on`. A recurring task becomes two lines: the next one
// (unticked, due on its next date) and then this one, done. Anything else is just
// ticked. Null if `line` isn't an unticked task.
export function completeLine(line: string, on: Day): string[] | null {
  const match = TASK.exec(line)
  const task = parseTask(line)
  if (!match || !task || task.checked) return null
  const [, open, , close, body] = match
  const done = `${open}x${close}${body.replace(DONE, '')} ✅ ${on}`
  if (!task.repeat) return [`${open}x${close}${body}`]
  const from = task.repeat.whenDone || !task.due ? on : task.due
  const next = nextAfter(task.repeat.schedule, from)
  const nextBody = task.due ? body.replace(DUE, `📅 ${next}`) : `${body} 📅 ${next}`
  return [`${open} ${close}${nextBody.replace(DONE, '')}`, done]
}

// What a task says, as the task dialog (TaskEditor) edits it.
export interface TaskFields {
  title: string
  due?: Day
  repeat?: { schedule: Schedule; whenDone: boolean }
}

export function taskFields(line: string): TaskFields | null {
  const task = parseTask(line)
  if (!task) return null
  return {
    title: task.title,
    ...(task.due && { due: task.due }),
    ...(task.repeat && {
      repeat: { schedule: task.repeat.schedule, whenDone: task.repeat.whenDone }
    })
  }
}

// The task line saying `fields` instead: same indent, tick and any other markers
// (✅, priorities...), with the 🔁 and 📅 rewritten. An unreadable 🔁 rule is
// replaced too, by whatever the dialog chose.
export function withFields(line: string, fields: TaskFields): string {
  const match = TASK.exec(line) ?? TASK.exec('- [ ] ')!
  const [, open, mark, close, body] = match
  const firstMarker = body.search(new RegExp(`[${MARKERS}]`, 'u'))
  const others = (firstMarker < 0 ? '' : body.slice(firstMarker))
    .replace(new RegExp(`🔁[^${MARKERS}]*`, 'u'), '')
    .replace(/📅\s*\d{4}-\d{2}-\d{2}/u, '')
    .replace(/\s+/g, ' ')
    .trim()
  const { schedule, whenDone } = fields.repeat ?? {}
  const parts = [
    fields.title.trim(),
    others,
    schedule && `🔁 ${describeSchedule(schedule)}${whenDone ? ' when done' : ''}`,
    fields.due && `📅 ${fields.due}`
  ]
  return `${open}${mark}${close}${parts.filter(Boolean).join(' ')}`
}

// A new, unticked task line saying `fields`.
export const newTaskLine = (fields: TaskFields): string => withFields('- [ ] ', fields)

// Where in a task line its 🔁 rule and 📅 date are, for drawing them as chips.
export function markerRanges(line: string): {
  repeat?: { from: number; to: number }
  due?: { from: number; to: number; day: Day }
} {
  if (!TASK.test(line)) return {}
  const rule = RULE.exec(line)
  const due = DUE.exec(line)
  return {
    ...(rule && { repeat: { from: rule.index, to: rule.index + rule[0].trimEnd().length } }),
    ...(due && { due: { from: due.index, to: due.index + due[0].length, day: due[1] } })
  }
}

// When an unticked task needs doing: its due date, or for a recurring task that
// doesn't have one yet, the first day from today it comes round on (today, unless
// it's only on certain days of the week). Undefined for tasks with no date that
// don't repeat.
export function dueDay(task: Task, on: Day): Day | undefined {
  if (task.due) return task.due
  const schedule = task.repeat?.schedule
  if (!schedule) return undefined
  if (schedule.kind === 'weekdays' && !schedule.days.includes(weekday(on))) {
    return nextAfter(schedule, on)
  }
  return on
}
