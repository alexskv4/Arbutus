// Calendar days, written the way they are in the garden's files: YYYY-MM-DD, in
// local time. Arithmetic goes through day numbers (days since 1970-01-01, UTC),
// so daylight saving can never make a day 23 or 25 hours long.

export type Day = string

const DAY_MS = 86_400_000
const pad = (n: number): string => String(n).padStart(2, '0')

// Today in local time (toISOString would give the UTC date, which is tomorrow for
// part of the day in many time zones).
export function today(): Day {
  const now = new Date()
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  return fromNumber(dayNumber(text)) === text
}

export function dayNumber(day: Day): number {
  const [year, month, date] = day.split('-').map(Number)
  return Date.UTC(year, month - 1, date) / DAY_MS
}

export const fromNumber = (n: number): Day => new Date(n * DAY_MS).toISOString().slice(0, 10)

export const addDays = (day: Day, n: number): Day => fromNumber(dayNumber(day) + n)

// Days from `from` to `to`: positive when `to` is later.
export const daysBetween = (from: Day, to: Day): number => dayNumber(to) - dayNumber(from)

// 0 is Sunday, as in Date.getDay.
export const weekday = (day: Day): number => new Date(dayNumber(day) * DAY_MS).getUTCDay()

// The Monday of the week `day` is in.
export const weekStart = (day: Day): Day => addDays(day, -((weekday(day) + 6) % 7))

// The same date `n` months on, or the month's last day if it's shorter (31 Jan + 1
// month is 28 or 29 Feb).
export function addMonths(day: Day, n: number): Day {
  const [year, month, date] = day.split('-').map(Number)
  const first = new Date(Date.UTC(year, month - 1 + n, 1))
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  return `${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}-${pad(Math.min(date, last))}`
}

export const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday'
]

// "today", "tomorrow", "yesterday", or the date ("Sat 24 Oct").
export function relativeDay(day: Day): string {
  const days = daysBetween(today(), day)
  if (days === 0) return 'today'
  if (days === 1) return 'tomorrow'
  if (days === -1) return 'yesterday'
  return shortDate(day)
}

// "Oct", the month a day is in.
export function monthName(day: Day): string {
  return new Date(dayNumber(day) * DAY_MS).toLocaleDateString(undefined, {
    month: 'short',
    timeZone: 'UTC'
  })
}

// "Mon 21 Oct", for showing a day.
export function shortDate(day: Day): string {
  const date = new Date(dayNumber(day) * DAY_MS)
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC'
  })
}
