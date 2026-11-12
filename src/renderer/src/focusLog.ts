import { useSyncExternalStore, type CSSProperties } from 'react'
import { FRONT_MATTER, field, withField } from './greenhouse/habits'
import { isDay, type Day } from './greenhouse/dates'

// The focus log: every stretch of focus the timer timed, in an ordinary note at
// the top of the garden, readable (and fixable) anywhere:
//
//   ---
//   focus-tags: Calculus, Organic Chemistry
//   ---
//   # Focus log
//
//   - 2026-11-11 14:30 · 25 min · Calculus
//   - 2026-11-11 15:10 · 12 min
//
// Each line is the day and time it ended, how long you focused, and its tag (what
// it was spent on), if it had one. The front matter lists the tags to choose from,
// so they go wherever the garden goes; a tag taken off the list stays on the
// lines that have it.

export const FOCUS_LOG = 'Focus log.md'
const TAGS_KEY = 'focus-tags'

export interface Session {
  day: Day
  // When it ended, HH:MM; '' if the line doesn't say.
  time: string
  minutes: number
  tag: string | null
}

export interface FocusLog {
  tags: string[]
  sessions: Session[]
}

const LINE =
  /^\s*[-*+]\s+(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}:\d{2}))?\s*·\s*(\d+)\s*min\b\s*(?:·\s*(.*?))?\s*$/

// A tag as it can be written: on one line, without the commas and dots that
// separate things in the log.
export const cleanTag = (name: string): string =>
  name
    .replace(/[,·\r\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)

export function parseLog(text: string): FocusLog {
  const front = FRONT_MATTER.exec(text)
  const tags: string[] = []
  for (const tag of (field(front?.[1], TAGS_KEY) ?? '').split(',').map(cleanTag)) {
    if (tag && !tags.some((other) => other.toLowerCase() === tag.toLowerCase())) tags.push(tag)
  }
  const sessions: Session[] = []
  for (const line of text.slice(front?.[0].length ?? 0).split(/\r?\n/)) {
    const match = LINE.exec(line)
    if (!match || !isDay(match[1])) continue
    sessions.push({
      day: match[1],
      time: match[2] ?? '',
      minutes: Number(match[3]),
      tag: match[4] ? match[4] : null
    })
  }
  return { tags, sessions }
}

const NEW_LOG = `---\n${TAGS_KEY}: \n---\n# Focus log\n\nEach stretch of focus the timer timed: when it ended, how long, and what it was spent on.\n`

export const withTags = (text: string, tags: string[]): string =>
  withField(text, TAGS_KEY, tags.join(', '))

// The file with `session` on the end (after a blank line, if it starts the list).
export function withSession(text: string, session: Session): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const line = `- ${session.day} ${session.time} · ${session.minutes} min${session.tag ? ` · ${session.tag}` : ''}`
  const trimmed = text.replace(/\s+$/, '')
  const lastLine = trimmed.split(/\r?\n/).at(-1) ?? ''
  return `${trimmed}${LINE.test(lastLine) ? eol : eol + eol}${line}${eol}`
}

// What's been read from the garden's log, for showing (null before it's read, or
// with no garden open).
let log: FocusLog | null = null
const listeners = new Set<() => void>()
const setLog = (next: FocusLog | null): void => {
  log = next
  listeners.forEach((listener) => listener())
}
export const useFocusLog = (): FocusLog | null =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => log
  )

// Called when the log's made, so the garden can show it.
let onCreated: () => void = () => {}
export const whenLogCreated = (listener: () => void): void => {
  onCreated = listener
}

// One change to the file at a time, each reading it afresh (it may have been
// edited), so none is lost.
let queue: Promise<unknown> = Promise.resolve()
function change(edit: (text: string) => string): Promise<void> {
  const next = queue.then(async () => {
    let text: string | null = null
    try {
      text = await window.api.readFile(FOCUS_LOG)
    } catch {
      // Not made yet.
    }
    const changed = edit(text ?? NEW_LOG)
    await window.api.writeFile(FOCUS_LOG, changed)
    setLog(parseLog(changed))
    if (text === null) onCreated()
  })
  queue = next.catch(() => {})
  return next
}

// Sessions waiting to be written: kept until a garden's open to write them to.
const UNWRITTEN = 'focus-unwritten'
function unwritten(): Session[] {
  try {
    const saved = JSON.parse(localStorage.getItem(UNWRITTEN) ?? '[]')
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}
function keepUnwritten(sessions: Session[]): void {
  try {
    if (sessions.length) localStorage.setItem(UNWRITTEN, JSON.stringify(sessions))
    else localStorage.removeItem(UNWRITTEN)
  } catch {
    // Lost, then.
  }
}

let gardenOpen = false

// Writes what's waiting into the log, one go at a time (so nothing's written twice).
let writing: Promise<void> = Promise.resolve()
function writeWaiting(): Promise<void> {
  writing = writing.then(async () => {
    const waiting = unwritten()
    if (!gardenOpen || waiting.length === 0) return
    try {
      await change((text) => waiting.reduce(withSession, text))
      // Any logged meanwhile were added after these.
      keepUnwritten(unwritten().slice(waiting.length))
    } catch (error) {
      console.error('Could not write the focus log', error)
    }
  })
  return writing
}

const pad = (n: number): string => String(n).padStart(2, '0')

// Logs `ms` of focus on `tag`, ended at `at`. Less than half a minute isn't kept.
export function logFocus(ms: number, tag: string | null, at = Date.now()): void {
  const minutes = Math.round(ms / 60_000)
  if (minutes < 1) return
  const end = new Date(at)
  const day = `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}`
  const time = `${pad(end.getHours())}:${pad(end.getMinutes())}`
  keepUnwritten([...unwritten(), { day, time, minutes, tag }])
  void writeWaiting()
}

// When a garden's opened: reads its log, then writes anything waiting.
export async function gardenOpened(): Promise<void> {
  gardenOpen = true
  setLog(null)
  await readLog()
  await writeWaiting()
}

// Reads the log again (it may have been edited).
export async function readLog(): Promise<void> {
  if (!gardenOpen) return
  try {
    setLog(parseLog(await window.api.readFile(FOCUS_LOG)))
  } catch {
    setLog({ tags: [], sessions: [] })
  }
}

export const addTag = (name: string): Promise<void> => {
  const tag = cleanTag(name)
  if (!tag) return Promise.resolve()
  return change((text) => {
    const { tags } = parseLog(text)
    if (tags.some((other) => other.toLowerCase() === tag.toLowerCase())) return text
    return withTags(text, [...tags, tag])
  })
}

export const removeTag = (name: string): Promise<void> =>
  change((text) =>
    withTags(
      text,
      parseLog(text).tags.filter((tag) => tag !== name)
    )
  )

// Minutes of focus by tag ('' for none), most first, from `since` on.
export function breakdown(sessions: Session[], since: Day | null): [string, number][] {
  const totals = new Map<string, number>()
  for (const session of sessions) {
    if (since && session.day < since) continue
    const key = session.tag ?? ''
    totals.set(key, (totals.get(key) ?? 0) + session.minutes)
  }
  return [...totals].sort((a, b) => b[1] - a[1])
}

// Each tag keeps its own colour, picked from its name: a hue, for --tag-hue (the
// .focus-tag styles in main.css).
export function tagStyle(tag: string): CSSProperties {
  let hash = 0
  for (let i = 0; i < tag.length; i++) hash = (hash * 31 + tag.charCodeAt(i)) | 0
  return { '--tag-hue': (Math.abs(hash) % 12) * 30 } as CSSProperties
}

// "1h 25m", "40m".
export function hours(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h ? `${h}h${m ? ` ${m}m` : ''}` : `${m}m`
}
