// Calendar events: lines in the month notes of the Calendar folder, readable
// anywhere. One note a month ("2026-11 November.md"), one line an event:
//
//   # November 2026
//
//   - 2026-11-03 09:00-10:00 Dentist #health
//   - 2026-11-07 Mum's birthday #family
//   - 2026-11-12 18:30 Climbing #fun 🔁 every week
//     Bring the new shoes.
//
// The date, then a time (or a start and end time; none is all day), the title,
// a #category, and 🔁 with how often it comes round (schedule.ts) if it repeats.
// An event over more than one day says when it ends after "to", with the time it
// ends on that day if it has times:
//
//   - 2027-02-12 to 2027-02-15 Ski trip #family
//   - 2027-02-12 18:00 to 2027-02-15 10:00 Ski trip #family
//
// It lives in the note of the month it starts in. Lines indented under an event
// are notes about it, and go wherever it goes. Anything else in the note is left
// alone.

import {
  addDays,
  addMonths,
  dayNumber,
  daysBetween,
  isDay,
  weekday,
  type Day
} from '../greenhouse/dates'
import { describeSchedule, nextAfter, parseSchedule, type Schedule } from '../greenhouse/schedule'

export const CALENDAR = 'Calendar'

export interface CalendarEvent {
  // The month note it's in, its line there, and that line as written (to find it
  // again if the note has changed since).
  path: string
  line: number
  text: string
  day: Day
  // The last day, for an event over more than one (always after `day`).
  endDay?: Day
  // "HH:MM", 24-hour. No start: all day. The end is on `endDay`, if there is one.
  start?: string
  end?: string
  title: string
  category?: string
  // Its own colour, by name (COLOURS), over its category's.
  colour?: Colour
  repeat?: { schedule: Schedule; written: string }
  // The lines indented under it.
  notes: string[]
}

// What the event dialog edits.
export interface EventFields {
  day: Day
  endDay?: Day
  start?: string
  end?: string
  title: string
  category?: string
  colour?: Colour
  repeat?: Schedule
}

// One time an event happens: itself, or a repeat of it on a later day. `day` is
// the day it starts, and `last` the day it ends (the same, unless it's over more
// than one).
export interface Occurrence {
  event: CalendarEvent
  day: Day
  last: Day
}

// The date, the time or times, and "to" and the end date (and time).
const EVENT =
  /^[-*+]\s+(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}:\d{2})(?:\s*[-–]\s*(\d{1,2}:\d{2}))?)?(?:(?:\s*(?:\.\.|→)\s*|\s+(?:to|–|-)\s+)(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}:\d{2}))?)?(?=\s|$)(.*)$/
const CATEGORY = /(?:^|\s)#([\p{L}\p{N}_/-]+)/u
const REPEAT = /🔁\s*([^🎨]*)/u
const COLOUR = /\s*🎨\s*([a-z]+)/iu
const INDENTED = /^(?:\s+\S|\s*$)/

const pad = (n: number): string => String(n).padStart(2, '0')

// "9:05" as "09:05"; null if it isn't a time of day.
export function cleanTime(time: string): string | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim())
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null
  return `${pad(Number(match[1]))}:${match[2]}`
}

export function parseEvent(path: string, lines: string[], at: number): CalendarEvent | null {
  const text = lines[at]
  const match = EVENT.exec(text)
  if (!match || !isDay(match[1])) return null
  // Over more than one day: only if it ends after it starts.
  const endDay = match[4] && isDay(match[4]) && match[4] > match[1] ? match[4] : null
  const start = match[2] ? cleanTime(match[2]) : null
  // A single day's end time is after its start; over more days, any time.
  const endTime = endDay ? match[5] : (match[3] ?? match[5])
  const end = endTime ? cleanTime(endTime) : null
  let rest = match[6]
  // Its colour first, wherever it's written: it can come after the 🔁 rule too.
  const named = COLOUR.exec(rest)
  const colour = named ? colourNamed(named[1]) : undefined
  if (named) rest = rest.replace(named[0], ' ')
  const rule = REPEAT.exec(rest)
  const schedule = rule ? parseSchedule(rule[1]) : null
  if (rule) rest = rest.slice(0, rule.index)
  const category = CATEGORY.exec(rest)
  if (category) rest = rest.replace(category[0], ' ')
  // The notes under it: the indented lines after it (blank ones only between them).
  const notes: string[] = []
  for (let i = at + 1; i < lines.length && INDENTED.test(lines[i]); i++) notes.push(lines[i])
  while (notes.length > 0 && notes.at(-1)!.trim() === '') notes.pop()
  return {
    path,
    line: at,
    text,
    day: match[1],
    ...(endDay && { endDay }),
    ...(start && { start }),
    ...(start && end && (endDay || end > start) && { end }),
    title: rest.replace(/\s+/g, ' ').trim(),
    ...(category && { category: category[1] }),
    ...(colour && { colour }),
    ...(rule && schedule && { repeat: { schedule, written: rule[1].trim() } }),
    notes
  }
}

// Every event in a month note.
export function parseEvents(path: string, text: string): CalendarEvent[] {
  const lines = text.split(/\r?\n/)
  return lines.flatMap((_, at) => parseEvent(path, lines, at) ?? [])
}

// The line an event is written as.
export function eventLine(fields: EventFields): string {
  const { day, endDay, start, end } = fields
  const when =
    endDay && endDay > day
      ? `${day}${start ? ` ${start}` : ''} to ${endDay}${start && end ? ` ${end}` : ''}`
      : `${day}${start ? ` ${start}${end ? `-${end}` : ''}` : ''}`
  const category = fields.category ? ` #${categoryName(fields.category)}` : ''
  const colour = fields.colour ? ` 🎨 ${fields.colour}` : ''
  const repeat = fields.repeat ? ` 🔁 ${describeSchedule(fields.repeat)}` : ''
  return `- ${when} ${fields.title.trim()}${category}${colour}${repeat}`
}

export const fieldsOf = (event: CalendarEvent): EventFields => ({
  day: event.day,
  ...(event.endDay && { endDay: event.endDay }),
  ...(event.start && { start: event.start }),
  ...(event.end && { end: event.end }),
  title: event.title,
  ...(event.category && { category: event.category }),
  ...(event.colour && { colour: event.colour }),
  ...(event.repeat && { repeat: event.repeat.schedule })
})

// A category as it can be written after #: no spaces.
export const categoryName = (name: string): string =>
  name
    .trim()
    .replace(/^#/, '')
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_/-]/gu, '')

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
]

// The month note a day's events go in: its name, and its heading.
export function monthNote(day: Day): { name: string; heading: string } {
  const month = MONTHS[Number(day.slice(5, 7)) - 1]
  return { name: `${day.slice(0, 7)} ${month}`, heading: `${month} ${day.slice(0, 4)}` }
}

// Whether a note in the Calendar folder is the one for `day`'s month.
export const isMonthNote = (path: string, day: Day): boolean =>
  (path.split('/').pop() ?? '').startsWith(day.slice(0, 7))

// Where a new event goes among the lines: after the last event (and its notes) on
// or before it, or before the first, or at the end.
function placeFor(lines: string[], line: string): number {
  const sortKey = (text: string): string | null => {
    const match = EVENT.exec(text)
    return match ? `${match[1]} ${match[2] ? cleanTime(match[2]) : ''}` : null
  }
  const key = sortKey(line) ?? ''
  let place = -1
  let first = -1
  for (let i = 0; i < lines.length; i++) {
    const other = sortKey(lines[i])
    if (other === null) continue
    if (first < 0) first = i
    if (other <= key) {
      place = i + 1
      while (place < lines.length && INDENTED.test(lines[place]) && lines[place].trim() !== '') {
        place++
      }
    }
  }
  if (place >= 0) return place
  return first
}

// The note with `block` (an event's line, and any notes under it) added in date
// order, or under the heading if it's the first.
export function withEvent(text: string, block: string[]): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.replace(/\s+$/, '').split(/\r?\n/)
  const at = placeFor(lines, block[0])
  if (at >= 0) lines.splice(at, 0, ...block)
  else lines.push(...(lines.join('').trim() ? [''] : []), ...block)
  return lines.join(eol) + eol
}

// Where an event's line is in `lines` now: where it was, or wherever that line
// has moved to. -1 if it's gone.
export function findEvent(lines: string[], event: CalendarEvent): number {
  return lines[event.line] === event.text ? event.line : lines.indexOf(event.text)
}

// The note without the event (and its notes), and what was taken out.
export function withoutEvent(
  text: string,
  event: CalendarEvent
): { text: string; block: string[] } {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  const at = findEvent(lines, event)
  if (at < 0) return { text, block: [] }
  const found = parseEvent(event.path, lines, at)
  const block = lines.splice(at, 1 + (found?.notes.length ?? 0))
  return { text: lines.join(eol), block }
}

// How many days an event lasts after the one it starts on.
const spanOf = (event: CalendarEvent): number =>
  event.endDay ? daysBetween(event.day, event.endDay) : 0

// Each time an event is on any day from `from` to `to` (both included): ones over
// more than one day that started before `from` and are still going too. Sorted by
// the day they start; then the longest first, all-day ones, and by time.
// Repeats go on forever, from the event's own day.
export function occurrences(events: CalendarEvent[], from: Day, to: Day): Occurrence[] {
  const found: Occurrence[] = []
  for (const event of events) {
    const span = spanOf(event)
    const add = (day: Day): number => found.push({ event, day, last: addDays(day, span) })
    // The earliest it can start and still be on by `from`.
    const since = addDays(from, -span)
    if (!event.repeat) {
      if (event.day >= since && event.day <= to) add(event.day)
      continue
    }
    const { schedule } = event.repeat
    if (schedule.kind === 'interval') {
      // The nth time is counted from its own day, so the 31st every month is the
      // 31st whenever the month has one (and the month's last day when it hasn't).
      // Starts close to the range rather than stepping all the way there.
      const { unit, every } = schedule
      const nth = (n: number): Day =>
        unit === 'day' || unit === 'week'
          ? addDays(event.day, n * every * (unit === 'week' ? 7 : 1))
          : addMonths(event.day, n * every * (unit === 'year' ? 12 : 1))
      // The longest each step can be, so the start is never past the range's first.
      const longest =
        (unit === 'day' ? 1 : unit === 'week' ? 7 : unit === 'month' ? 31 : 366) * every
      let n = Math.max(0, Math.floor(daysBetween(event.day, since) / longest) - 1)
      for (let day = nth(n); day <= to; day = nth(++n)) {
        if (day >= since) add(day)
      }
      continue
    }
    // On certain weekdays, or N times a week (taken as weekly, on its own weekday):
    // from its own day, or from the week before the range if that's later.
    const weeksBehind = Math.floor(daysBetween(event.day, since) / 7) - 1
    let day = weeksBehind > 0 ? addDays(event.day, weeksBehind * 7) : event.day
    if (schedule.kind === 'weekdays' && !schedule.days.includes(weekday(day))) {
      day = nextAfter(schedule, day)
    }
    for (; day <= to; day = nextAfter(schedule, day)) {
      if (day >= since) add(day)
    }
  }
  return found.sort(
    (a, b) =>
      dayNumber(a.day) - dayNumber(b.day) ||
      spanOf(b.event) - spanOf(a.event) ||
      Number(!!a.event.start) - Number(!!b.event.start) ||
      (a.event.start ?? '').localeCompare(b.event.start ?? '') ||
      a.event.title.localeCompare(b.event.title)
  )
}

// Whether an occurrence is on `day`.
export const isOn = (found: Occurrence, day: Day): boolean => found.day <= day && found.last >= day

// What's on `day`, from `found` (occurrences over a range that includes it).
export const onDay = (found: Occurrence[], day: Day): Occurrence[] =>
  found.filter((one) => isOn(one, day))

// For each week (from its Monday, among `days`), which row each event over more than
// one day takes in it, so its bar runs straight across the days: the first row free
// on all of its days that week. Keyed by the event's start and its line.
export function lanes(found: Occurrence[], days: Day[]): Map<string, number> {
  const rows = new Map<string, number>()
  for (let w = 0; w < days.length; w += 7) {
    const week = days.slice(w, w + 7)
    const taken: Set<number>[] = week.map(() => new Set())
    for (const one of found) {
      if (one.day === one.last || one.last < week[0] || one.day > week[6]) continue
      const covered = week.flatMap((day, i) => (isOn(one, day) ? [i] : []))
      let row = 0
      while (covered.some((i) => taken[i].has(row))) row++
      for (const i of covered) taken[i].add(row)
      rows.set(`${occurrenceKey(one)}@${week[0]}`, row)
    }
  }
  return rows
}

// Tells occurrences apart: the event (its note and line) and the day it starts.
export const occurrenceKey = (found: Occurrence): string =>
  `${found.event.path}:${found.event.line}:${found.day}`

// "9:00 AM" or "09:00", as the computer shows times.
export function showTime(time: string): string {
  const [hours, minutes] = time.split(':').map(Number)
  return new Date(2000, 0, 1, hours, minutes).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit'
  })
}

// "Dec 29", for the ends of an event over more than one day.
const dayAndMonth = (day: Day): string =>
  new Date(dayNumber(day) * 86_400_000).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  })

// When it is: "All day", "9:00 AM", "9:00 AM – 10:00 AM"; over more than one day,
// "Dec 29 – Jan 2", or "Dec 29, 6:00 PM – Jan 2, 10:00 AM".
export function showTimes({ event, day, last }: Occurrence): string {
  const { start, end } = event
  if (day !== last) {
    const from = `${dayAndMonth(day)}${start ? `, ${showTime(start)}` : ''}`
    const to = `${dayAndMonth(last)}${start && end ? `, ${showTime(end)}` : ''}`
    return `${from} – ${to}`
  }
  if (!start) return 'All day'
  return end ? `${showTime(start)} – ${showTime(end)}` : showTime(start)
}

// "Day 2 of 5", for a day partway through an event over more than one.
export const dayOf = ({ day, last }: Occurrence, on: Day): string =>
  `Day ${daysBetween(day, on) + 1} of ${daysBetween(day, last) + 1}`

// The colours events and categories can be, by name, in the order of the theme's
// --calendar-1 ... --calendar-8. Names, not colours, are written in the notes, so
// each theme draws them its own way.
export const COLOURS = [
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'pink',
  'red'
] as const
export type Colour = (typeof COLOURS)[number]
export const CATEGORY_COLOURS = COLOURS.length

// The colour a name means (any case), if it's one of them.
export function colourNamed(name: string): Colour | undefined {
  const lower = name.trim().toLowerCase()
  return COLOURS.find((colour) => colour === lower)
}

// A colour as the theme draws it.
export const colourVar = (colour: Colour): string =>
  `var(--calendar-${COLOURS.indexOf(colour) + 1})`

// The categories the events are in, A to Z.
export const categoriesOf = (events: CalendarEvent[]): string[] =>
  [...new Set(events.flatMap((event) => (event.category ? [event.category] : [])))].sort((a, b) =>
    a.localeCompare(b)
  )

// The colour a category's name picks, from 0.
function slotOf(category: string): number {
  const name = category.toLowerCase()
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0
  return Math.abs(hash) % CATEGORY_COLOURS
}

// Each category's colour, one of the theme's. One given a colour (in the
// Categories note: `chosen`, by name in lower case) has it. The rest each take the
// one their name picks, so they mostly keep it as categories come and go, unless
// another has it already: then the next free one, so no two share until all are
// in use.
export function categoryColours(
  categories: string[],
  chosen: ReadonlyMap<string, Colour> = new Map()
): (category?: string) => string {
  const taken = new Map<string, number>()
  const used = new Set<number>()
  for (const [name, colour] of chosen) {
    taken.set(name, COLOURS.indexOf(colour))
    used.add(COLOURS.indexOf(colour))
  }
  for (const category of [...new Set(categories.map((name) => name.toLowerCase()))].sort()) {
    if (taken.has(category)) continue
    let slot = slotOf(category)
    for (let tries = 0; used.has(slot) && tries < CATEGORY_COLOURS; tries++) {
      slot = (slot + 1) % CATEGORY_COLOURS
    }
    taken.set(category, slot)
    used.add(slot)
  }
  return (category) => {
    if (!category) return 'var(--calendar-none)'
    const slot = taken.get(category.toLowerCase()) ?? slotOf(category)
    return `var(--calendar-${slot + 1})`
  }
}

// An event's colour: its own, or its category's.
export const eventColour = (
  event: { colour?: Colour; category?: string },
  ofCategory: (category?: string) => string
): string => (event.colour ? colourVar(event.colour) : ofCategory(event.category))

// The categories' colours, in the Calendar folder's Categories note, readable
// anywhere:
//
//   # Categories
//
//   - work: blue
//   - family: pink
//
// A category not in it gets a colour by itself (categoryColours).
export const CATEGORIES_NOTE = 'Categories'
const CATEGORY_LINE = /^\s*[-*+]\s+#?([\p{L}\p{N}_/-]+)\s*:\s*([A-Za-z]+)\s*$/u

export const isCategoriesNote = (path: string): boolean =>
  (path.split('/').pop() ?? '').toLowerCase() === `${CATEGORIES_NOTE.toLowerCase()}.md`

// Each category's chosen colour, by its name in lower case.
export function parseCategoryColours(text: string): Map<string, Colour> {
  const chosen = new Map<string, Colour>()
  for (const line of text.split(/\r?\n/)) {
    const match = CATEGORY_LINE.exec(line)
    const colour = match && colourNamed(match[2])
    if (match && colour) chosen.set(match[1].toLowerCase(), colour)
  }
  return chosen
}

// The Categories note with `category` given `colour` (its line changed, or a new
// one at the end), or with its line taken out (null: back to choosing by itself).
export function withCategoryColour(text: string, category: string, colour: Colour | null): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.replace(/\s+$/, '').split(/\r?\n/)
  const at = lines.findIndex(
    (line) => CATEGORY_LINE.exec(line)?.[1].toLowerCase() === category.toLowerCase()
  )
  const line = `- ${category}: ${colour}`
  if (at >= 0) {
    if (colour) lines[at] = line
    else lines.splice(at, 1)
    // No blank lines left at the end.
    while (lines.length > 1 && lines.at(-1)!.trim() === '') lines.pop()
  } else if (colour) {
    const last = lines.findLastIndex((other) => CATEGORY_LINE.test(other))
    if (last >= 0) lines.splice(last + 1, 0, line)
    else lines.push(...(lines.join('').trim() ? [''] : []), line)
  }
  return lines.join(eol) + eol
}
