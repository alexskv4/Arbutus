// Habits: the plants in the greenhouse. Each is an ordinary note in the Greenhouse
// folder, readable anywhere:
//
//   ---
//   habit: every day
//   ---
//   # Stretch
//
//   - 2026-10-21
//   - 2026-10-22
//
// The schedule is in the front matter, and each day it was done ("watered") is a
// list item starting with the date. Anything else in the note is left alone, so
// it can hold notes too, even after a date ("- 2026-10-22 felt stiff"). The front
// matter can also say which plant it grows as ("plant: 1"): which of the theme's
// plants, by its place (plants/index.ts).

import { addDays, dayNumber, isDay, weekStart, weekday, type Day } from './dates'
import { describeSchedule, nextAfter, parseSchedule, type Schedule } from './schedule'

export const GREENHOUSE = 'Greenhouse'

// How many plants every theme has for habits to grow as.
export const PLANT_SLOTS = 5
// The names plants were once chosen by, in their places: still understood.
const PLANT_NAMES = ['sprig', 'fern', 'tulip', 'cactus', 'sunflower']

// Habits with no schedule (or one this app can't read) are taken as daily.
const DAILY: Schedule = { kind: 'interval', unit: 'day', every: 1 }

export interface Habit {
  path: string
  name: string
  schedule: Schedule
  // The schedule as written, if it couldn't be read (so it can be pointed out).
  unreadable?: string
  // Which of the theme's plants it grows as, from 0.
  plant: number
  // Every day it was watered, oldest first, without repeats.
  days: Day[]
}

export const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/
const LOG_LINE = /^\s*[-*+]\s+(\d{4}-\d{2}-\d{2})(?=\s|$)/

// A front matter value, without quotes.
export const field = (front: string | undefined, key: string): string | undefined =>
  front
    ?.match(new RegExp(`^${key}:\\s*(.*)$`, 'm'))?.[1]
    .trim()
    .replace(/^["']|["']$/g, '')

// Without a plant chosen, one picked from the name, so each habit keeps its look.
function plantFor(name: string): number {
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0
  return Math.abs(hash) % PLANT_SLOTS
}

// The plant chosen in the front matter: a place, or one of the old names.
function chosenPlant(written: string | undefined): number | undefined {
  if (written === undefined) return undefined
  if (/^\d+$/.test(written)) return Number(written) < PLANT_SLOTS ? Number(written) : undefined
  const named = PLANT_NAMES.indexOf(written.toLowerCase())
  return named < 0 ? undefined : named
}

export function parseHabit(path: string, text: string): Habit {
  const name = (path.split('/').pop() ?? path).replace(/\.md$/i, '')
  const front = FRONT_MATTER.exec(text)
  const written = field(front?.[1], 'habit')
  const chosen = chosenPlant(field(front?.[1], 'plant'))
  const schedule = written ? parseSchedule(written) : null
  const body = front ? text.slice(front[0].length) : text
  const days = new Set<Day>()
  for (const line of body.split(/\r?\n/)) {
    const day = LOG_LINE.exec(line)?.[1]
    if (day && isDay(day)) days.add(day)
  }
  return {
    path,
    name,
    schedule: schedule ?? DAILY,
    unreadable: written && !schedule ? written : undefined,
    plant: chosen ?? plantFor(name),
    days: [...days].sort()
  }
}

// A new habit's file.
export function habitFile(name: string, schedule: Schedule): string {
  return `---\nhabit: ${describeSchedule(schedule)}\n---\n# ${name}\n`
}

// The file without `key` in its front matter.
export function withoutField(text: string, key: string): string {
  const front = FRONT_MATTER.exec(text)
  if (!front) return text
  const inside = front[1].replace(new RegExp(`^${key}:.*(?:\\r?\\n|$)`, 'm'), '')
  return text.replace(front[1], inside.replace(/\r?\n$/, ''))
}

// The file with `key: value` set in its front matter (adding front matter if
// there's none).
export function withField(text: string, key: string, value: string): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const line = `${key}: ${value}`
  const pattern = new RegExp(`^${key}:.*$`, 'm')
  const front = FRONT_MATTER.exec(text)
  if (!front) return `---${eol}${line}${eol}---${eol}${text}`
  const inside = pattern.test(front[1])
    ? front[1].replace(pattern, line)
    : `${front[1]}${eol}${line}`
  return text.replace(front[1], inside)
}

export const withSchedule = (text: string, schedule: Schedule): string =>
  withField(text, 'habit', describeSchedule(schedule))

export const withPlant = (text: string, plant: number): string =>
  withField(text, 'plant', String(plant))

// The file with `day` watered: a "- YYYY-MM-DD" line among the others, in date
// order (or a new list at the end). Unchanged if it's already there.
export function water(text: string, day: Day): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const front = FRONT_MATTER.exec(text)?.[0].length ?? 0
  const head = text.slice(0, front)
  const lines = text.slice(front).split(/\r?\n/)
  const logged = lines.map((line) => LOG_LINE.exec(line)?.[1])
  if (logged.includes(day)) return text
  const entry = `- ${day}`
  const later = logged.findIndex((other) => other !== undefined && other > day)
  const lastLogged = logged.findLastIndex((other) => other !== undefined)
  if (later >= 0) lines.splice(later, 0, entry)
  else if (lastLogged >= 0) lines.splice(lastLogged + 1, 0, entry)
  else {
    // A new list after the text, a blank line apart.
    while (lines.length > 0 && lines.at(-1) === '') lines.pop()
    lines.push(...(lines.length > 0 ? ['', entry, ''] : [entry, '']))
  }
  return head + lines.join(eol)
}

// The file with `day` no longer watered. Only bare date lines are taken out: one
// with a note after the date is left, so writing is never lost (`kept` says so).
export function unwater(text: string, day: Day): { text: string; kept: boolean } {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const front = FRONT_MATTER.exec(text)?.[0].length ?? 0
  const lines = text.slice(front).split(/\r?\n/)
  const left = lines.filter(
    (line) => LOG_LINE.exec(line)?.[1] !== day || line.trim() !== `- ${day}`
  )
  const kept = left.some((line) => LOG_LINE.exec(line)?.[1] === day)
  return { text: text.slice(0, front) + left.join(eol), kept }
}

// How a habit is doing on `day` (usually today).
export interface HabitState {
  wateredToday: boolean
  // Still to be done today.
  due: boolean
  // Times in a row it's been kept up, counted in `streakUnit`s.
  streak: number
  streakUnit: 'day' | 'time' | 'week'
  // How many times in a row it's been missed since it was last kept up, up to 3:
  // 0 is fine, 3 is as wilted as a plant gets (it never dies).
  thirst: 0 | 1 | 2 | 3
  // How grown it is, from all the care it's ever had: 0 a sprout ... 4 flowering.
  stage: 0 | 1 | 2 | 3 | 4
  total: number
  // For "N times a week": how many so far this week, and the aim.
  thisWeek?: { done: number; aim: number }
  // For schedules with gaps: when it's next due, if not today.
  nextDue?: Day
}

// Waterings needed to reach each growth stage.
const STAGES = [0, 3, 10, 30, 90]

const cap = (n: number): 0 | 1 | 2 | 3 => Math.min(3, Math.max(0, n)) as 0 | 1 | 2 | 3

export function habitState(habit: Habit, on: Day): HabitState {
  const days = habit.days.filter((day) => day <= on)
  const done = new Set(days)
  const wateredToday = done.has(on)
  const total = days.length
  const stage = STAGES.findLastIndex((needed) => total >= needed) as HabitState['stage']
  const first = days[0]
  const last = days.at(-1)
  const { schedule } = habit
  const base = { wateredToday, total, stage }

  if (schedule.kind === 'interval') {
    const streakUnit = schedule.unit === 'day' && schedule.every === 1 ? 'day' : 'time'
    if (!last) return { ...base, due: true, streak: 0, streakUnit, thirst: 0 }
    // Each time it fell due after the last watering and wasn't done is a miss.
    let missed = 0
    for (
      let due = nextAfter(schedule, last);
      due < on && missed < 3;
      due = nextAfter(schedule, due)
    ) {
      missed++
    }
    // Waterings in a row, each no later than the one before was next due.
    let streak = 0
    if (missed === 0) {
      streak = 1
      for (let i = days.length - 1; i > 0 && nextAfter(schedule, days[i - 1]) >= days[i]; i--) {
        streak++
      }
    }
    const next = nextAfter(schedule, last)
    return {
      ...base,
      due: !wateredToday && next <= on,
      streak,
      streakUnit,
      thirst: cap(missed),
      nextDue: next > on ? next : undefined
    }
  }

  if (schedule.kind === 'weekdays') {
    const scheduled = (day: Day): boolean => schedule.days.includes(weekday(day))
    // Scheduled days missed since the last watering (before today).
    let missed = 0
    if (last) {
      for (let day = addDays(last, 1); day < on && missed < 3; day = addDays(day, 1)) {
        if (scheduled(day)) missed++
      }
    }
    // Scheduled days kept, back from today (or yesterday, if today's not done yet).
    let streak = 0
    if (first) {
      let day = scheduled(on) && !wateredToday ? addDays(on, -1) : on
      for (; day >= first; day = addDays(day, -1)) {
        if (!scheduled(day)) continue
        if (!done.has(day)) break
        streak++
      }
    }
    let nextDue: Day | undefined
    if (!scheduled(on) || wateredToday) nextDue = nextAfter(schedule, on)
    return {
      ...base,
      due: scheduled(on) && !wateredToday,
      streak,
      streakUnit: 'time',
      thirst: cap(missed),
      nextDue
    }
  }

  // N times a week.
  const aim = schedule.times
  const inWeek = (start: Day): number => days.filter((day) => weekStart(day) === start).length
  const thisWeek = weekStart(on)
  const doneThisWeek = inWeek(thisWeek)
  // Whole weeks in a row that fell short, back from last week, since it was planted.
  let missed = 0
  if (first) {
    for (
      let week = addDays(thisWeek, -7);
      week >= weekStart(first) && missed < 3 && inWeek(week) < aim;
      week = addDays(week, -7)
    ) {
      missed++
    }
  }
  // Weeks in a row that met the aim, back from this week (if it has) or last week.
  let streak = 0
  if (first) {
    let week = doneThisWeek >= aim ? thisWeek : addDays(thisWeek, -7)
    for (; week >= weekStart(first) && inWeek(week) >= aim; week = addDays(week, -7)) streak++
  }
  return {
    ...base,
    due: !wateredToday && doneThisWeek < aim,
    streak,
    streakUnit: 'week',
    thirst: cap(missed),
    thisWeek: { done: doneThisWeek, aim },
    nextDue: doneThisWeek >= aim ? addDays(thisWeek, 7) : undefined
  }
}

// Days from the earliest watering to `on`, for the calendar (at least `weeks` weeks).
export function calendarStart(habit: Habit, on: Day, weeks: number): Day {
  const earliest = weekStart(addDays(on, -7 * (weeks - 1)))
  return habit.days[0] && dayNumber(habit.days[0]) < dayNumber(earliest)
    ? weekStart(habit.days[0])
    : earliest
}
