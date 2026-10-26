// Trackers: a number logged each day (weight, sleep, pages read...), growing as a
// vine up a trellis in the greenhouse. Each is an ordinary note in the Greenhouse
// folder, readable anywhere:
//
//   ---
//   tracker: kg
//   better: up
//   goal: 75
//   ---
//   # Weight
//
//   - 2026-10-22 72.1
//   - 2026-10-23 72.4
//
// "tracker" says it's a tracker, and what it's measured in (it can be left
// blank). "better" is which way is good: up (the default) or down. "goal" is
// optional. Each day logged is a list item: the date, then the number; anything
// written after the number is kept. One number a day: logging again replaces it.
//
// "tracker: time" measures a length of time, written hours:minutes ("- 2026-10-24
// 2:45"; the goal too). "2h 45m", "2h" and "45m" are understood as well, and a
// bare number is hours ("2.75"), so a tracker kept in hours can become a time one.
// Its values are minutes.

import { addDays, isDay, type Day } from './dates'
import { FRONT_MATTER, field, withField, withoutField } from './habits'

export type Better = 'up' | 'down'

export interface Entry {
  day: Day
  value: number
}

export interface Tracker {
  path: string
  name: string
  unit: string
  // Measures time: its values are minutes.
  time: boolean
  better: Better
  goal?: number
  // Oldest first, one a day.
  entries: Entry[]
}

// The date, then the number: "72.4", or a time ("2:45", "2h 45m", "2h", "45m").
const ENTRY =
  /^(\s*[-*+]\s+(\d{4}-\d{2}-\d{2})\s+)(\d+\s*h(?:\s*\d+\s*m(?:in)?)?|\d+\s*m(?:in)?|-?\d+(?:[.,]\d+)?(?::[0-5]\d)?)(?=\s|$)/i

// A number as written: "72.4", or "72,4" the way much of the world writes it.
export function readNumber(text: string): number | undefined {
  const value = Number(text.trim().replace(',', '.'))
  return text.trim() !== '' && Number.isFinite(value) ? value : undefined
}

export const isTime = (unit: string): boolean => unit.trim().toLowerCase() === 'time'

// A length of time as written, in minutes: "2:45", "2h 45m", "2h", "45m", or a
// bare number of hours ("2.75").
export function readTime(text: string): number | undefined {
  const written = text.trim().toLowerCase()
  const clock = /^(\d+):([0-5]\d)$/.exec(written)
  if (clock) return Number(clock[1]) * 60 + Number(clock[2])
  const parts = /^(?:(\d+)\s*h)?\s*(?:(\d+)\s*m(?:in)?)?$/.exec(written)
  if (parts && (parts[1] || parts[2])) return Number(parts[1] ?? 0) * 60 + Number(parts[2] ?? 0)
  const hours = readNumber(written)
  return hours === undefined || hours < 0 ? undefined : Math.round(hours * 60)
}

// A value as written in the file: hours:minutes for time, else the number.
export const writeValue = (value: number, time: boolean): string =>
  time
    ? `${Math.floor(Math.round(value) / 60)}:${String(Math.round(value) % 60).padStart(2, '0')}`
    : String(value)

// A value as written (or typed): a time for `time`, else a number.
export const readValue = (text: string, time: boolean): number | undefined =>
  time ? readTime(text) : readNumber(text)

// Whether a Greenhouse note is a tracker rather than a habit.
export const isTracker = (text: string): boolean =>
  field(FRONT_MATTER.exec(text)?.[1], 'tracker') !== undefined

export function parseTracker(path: string, text: string): Tracker {
  const front = FRONT_MATTER.exec(text)
  const unit = field(front?.[1], 'tracker') ?? ''
  const time = isTime(unit)
  const goal = readValue(field(front?.[1], 'goal') ?? '', time)
  const byDay = new Map<Day, number>()
  for (const line of (front ? text.slice(front[0].length) : text).split(/\r?\n/)) {
    const match = ENTRY.exec(line)
    const value = match ? readValue(match[3], time) : undefined
    if (match && isDay(match[2]) && value !== undefined) byDay.set(match[2], value)
  }
  return {
    path,
    name: (path.split('/').pop() ?? path).replace(/\.md$/i, ''),
    unit,
    time,
    better: field(front?.[1], 'better')?.toLowerCase() === 'down' ? 'down' : 'up',
    ...(goal !== undefined && { goal }),
    entries: [...byDay]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, value]) => ({ day, value }))
  }
}

export interface TrackerSettings {
  unit: string
  better: Better
  goal?: number
}

// A new tracker's file.
export function trackerFile(name: string, settings: TrackerSettings): string {
  return withSettings(`---\ntracker: ${settings.unit}\n---\n# ${name}\n`, settings)
}

// The file with its unit, which way is better, and its goal (or none) as given.
export function withSettings(text: string, { unit, better, goal }: TrackerSettings): string {
  const withUnit = withField(text, 'tracker', unit.trim())
  const withBetter = withField(withUnit, 'better', better)
  return goal === undefined
    ? withoutField(withBetter, 'goal')
    : withField(withBetter, 'goal', writeValue(goal, isTime(unit)))
}

// The file with `value` logged on `day` (minutes, for `time`): the day's line
// changed if there is one (keeping anything written after the number), or a new
// one among the others in date order (or a new list at the end).
export function withEntry(text: string, day: Day, value: number, time = false): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const front = FRONT_MATTER.exec(text)?.[0].length ?? 0
  const lines = text.slice(front).split(/\r?\n/)
  const logged = lines.map((line) => ENTRY.exec(line))
  const written = writeValue(value, time)
  const same = logged.findIndex((match) => match?.[2] === day)
  if (same >= 0) {
    const match = logged[same]!
    lines[same] = match[1] + written + lines[same].slice(match[0].length)
    return text.slice(0, front) + lines.join(eol)
  }
  const entry = `- ${day} ${written}`
  const later = logged.findIndex((match) => match !== null && match[2] > day)
  const last = logged.findLastIndex((match) => match !== null)
  if (later >= 0) lines.splice(later, 0, entry)
  else if (last >= 0) lines.splice(last + 1, 0, entry)
  else {
    // A new list after the text, a blank line apart.
    while (lines.length > 0 && lines.at(-1) === '') lines.pop()
    lines.push(...(lines.length > 0 ? ['', entry, ''] : [entry, '']))
  }
  return text.slice(0, front) + lines.join(eol)
}

// The file without `day`'s entry.
export function withoutEntry(text: string, day: Day): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const front = FRONT_MATTER.exec(text)?.[0].length ?? 0
  const lines = text.slice(front).split(/\r?\n/)
  return text.slice(0, front) + lines.filter((line) => ENTRY.exec(line)?.[2] !== day).join(eol)
}

// The entries from `from` on (all of them without it).
export const since = (entries: Entry[], from?: Day): Entry[] =>
  from ? entries.filter((entry) => entry.day >= from) : entries

// How much it's changed over the last week: the latest number less the one a week
// before it (or the nearest before that). Undefined without both.
export function weekChange(entries: Entry[]): number | undefined {
  const latest = entries.at(-1)
  if (!latest) return undefined
  const weekAgo = addDays(latest.day, -7)
  const before = entries.findLast((entry) => entry.day <= weekAgo) ?? entries[0]
  return before === latest ? undefined : latest.value - before.value
}

// Whether a change is for the better (a change of nothing is neither).
export const isBetter = (change: number, better: Better): boolean =>
  better === 'up' ? change > 0 : change < 0

// Whether the goal's been reached.
export function reached(tracker: Tracker): boolean {
  const latest = tracker.entries.at(-1)
  if (tracker.goal === undefined || !latest) return false
  return tracker.better === 'up' ? latest.value >= tracker.goal : latest.value <= tracker.goal
}

// A number for showing: no more decimals than it needs, up to two.
export const formatNumber = (value: number): string => String(Math.round(value * 100) / 100)

// A length of time for showing: "2h 45m", "3h", "45m".
export function formatTime(minutes: number): string {
  const whole = Math.round(Math.abs(minutes))
  const hours = Math.floor(whole / 60)
  const rest = whole % 60
  if (hours === 0) return `${rest}m`
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`
}

// A tracker's value for showing, with its unit: "72.4 kg", "2h 45m".
export const showValue = (value: number, tracker: Pick<Tracker, 'unit' | 'time'>): string =>
  tracker.time
    ? formatTime(value)
    : tracker.unit
      ? `${formatNumber(value)} ${tracker.unit}`
      : formatNumber(value)

// A change for showing: "+0.6 kg", "−1.2", "−25m".
export const formatChange = (change: number, tracker: Pick<Tracker, 'unit' | 'time'>): string =>
  `${change > 0 ? '+' : change < 0 ? '−' : '±'}${showValue(Math.abs(change), tracker)}`

// The lowest, highest and average of some entries.
export function summary(entries: Entry[]): { low: number; high: number; average: number } | null {
  if (entries.length === 0) return null
  const values = entries.map((entry) => entry.value)
  return {
    low: Math.min(...values),
    high: Math.max(...values),
    average: values.reduce((sum, value) => sum + value, 0) / values.length
  }
}

// How much one press of a − or + button changes a number by: as fine as the
// tracker's numbers are written (72.4 goes by 0.1), at least 1 for whole numbers;
// a quarter of an hour for time.
export function stepFor({ entries, time }: Pick<Tracker, 'entries' | 'time'>): number {
  if (time) return 15
  const decimals = Math.max(
    0,
    ...entries.slice(-10).map((entry) => (String(entry.value).split('.')[1] ?? '').length)
  )
  return 10 ** -Math.min(decimals, 2)
}
