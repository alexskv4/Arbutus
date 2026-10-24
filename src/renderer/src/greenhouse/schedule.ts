// How often something comes round, written in plain words: "every day", "every 3
// days", "3 times a week", "every Monday and Thursday", "every weekday", "every
// month". Habits use these, and so do recurring tasks (🔁 every week).

import { addDays, addMonths, WEEKDAY_NAMES, weekday, type Day } from './dates'

export type Schedule =
  // Once every `every` days, weeks, months or years.
  | { kind: 'interval'; unit: 'day' | 'week' | 'month' | 'year'; every: number }
  // On these days of the week (0 is Sunday).
  | { kind: 'weekdays'; days: number[] }
  // Any `times` days in each week (Monday to Sunday).
  | { kind: 'perWeek'; times: number }

const DAY_WORDS: [RegExp, number][] = [
  [/^sun(day)?s?$/, 0],
  [/^mon(day)?s?$/, 1],
  [/^tue(s|sday)?s?$/, 2],
  [/^wed(nesday)?s?$/, 3],
  [/^thu(r|rs|rsday)?s?$/, 4],
  [/^fri(day)?s?$/, 5],
  [/^sat(urday)?s?$/, 6]
]

const NUMBER_WORDS: Record<string, number> = {
  once: 1,
  twice: 2,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  other: 2
}

const count = (word: string): number => NUMBER_WORDS[word] ?? Number(word)

// The schedule `text` describes, or null if it isn't one.
export function parseSchedule(text: string): Schedule | null {
  const words = text.trim().toLowerCase().replace(/\s+/g, ' ')

  const simple: Record<string, Schedule> = {
    daily: { kind: 'interval', unit: 'day', every: 1 },
    weekly: { kind: 'interval', unit: 'week', every: 1 },
    monthly: { kind: 'interval', unit: 'month', every: 1 },
    yearly: { kind: 'interval', unit: 'year', every: 1 },
    annually: { kind: 'interval', unit: 'year', every: 1 }
  }
  if (simple[words]) return simple[words]

  // every day, every 3 days, every other week, every month...
  const interval =
    /^(?:every|each) (?:(\d+|other|two|three|four|five|six) )?(day|week|month|year)s?$/.exec(words)
  if (interval) {
    const every = interval[1] ? count(interval[1]) : 1
    if (every >= 1) {
      return { kind: 'interval', unit: interval[2] as 'day' | 'week' | 'month' | 'year', every }
    }
  }

  // 3 times a week, 3x a week, twice a week, once per week, 4 times weekly...
  const perWeek =
    /^(\d+|once|twice|one|two|three|four|five|six|seven)(?: ?x| times?)? (?:a|per|each|every) week$|^(\d+|once|twice|two|three|four|five|six) (?:times )?weekly$/.exec(
      words
    )
  if (perWeek) {
    const times = count(perWeek[1] ?? perWeek[2])
    if (times >= 7) return { kind: 'interval', unit: 'day', every: 1 }
    if (times >= 1) return { kind: 'perWeek', times }
  }

  // every weekday, weekends, every Monday, Wednesday and Friday, on Tuesdays...
  const named = /^(?:(?:every|each|on) )?(.+)$/.exec(words)
  if (named) {
    const list = named[1]
    if (/^week ?days?$/.test(list)) return { kind: 'weekdays', days: [1, 2, 3, 4, 5] }
    if (/^week ?ends?$/.test(list)) return { kind: 'weekdays', days: [0, 6] }
    const parts = list.split(/\s*(?:,|&|\band\b|\/)\s*/).filter(Boolean)
    const days = parts.map((part) => DAY_WORDS.find(([pattern]) => pattern.test(part))?.[1])
    if (days.length > 0 && days.every((day) => day !== undefined)) {
      return { kind: 'weekdays', days: [...new Set(days as number[])].sort((a, b) => a - b) }
    }
  }
  return null
}

const plural = (n: number, word: string): string => (n === 1 ? word : `${n} ${word}s`)

// "a, b and c"
function listOf(items: string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
}

// The schedule in the words this app writes it with.
export function describeSchedule(schedule: Schedule): string {
  if (schedule.kind === 'interval') return `every ${plural(schedule.every, schedule.unit)}`
  if (schedule.kind === 'perWeek') {
    const times = { 1: 'once', 2: 'twice' }[schedule.times] ?? `${schedule.times} times`
    return `${times} a week`
  }
  const days = schedule.days.join()
  if (days === '1,2,3,4,5') return 'every weekday'
  if (days === '0,6') return 'every weekend'
  // Monday first, as in the week.
  const ordered = [...schedule.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
  return `every ${listOf(ordered.map((day) => WEEKDAY_NAMES[day]))}`
}

// The next time it comes round after `day`. ("N times a week" has no fixed days,
// so it's taken as every week.)
export function nextAfter(schedule: Schedule, day: Day): Day {
  if (schedule.kind === 'weekdays') {
    for (let n = 1; n <= 7; n++) {
      if (schedule.days.includes(weekday(addDays(day, n)))) return addDays(day, n)
    }
  }
  if (schedule.kind === 'interval') {
    const { unit, every } = schedule
    if (unit === 'day') return addDays(day, every)
    if (unit === 'week') return addDays(day, every * 7)
    return addMonths(day, unit === 'month' ? every : every * 12)
  }
  return addDays(day, 7)
}
