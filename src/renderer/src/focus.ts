import { useSyncExternalStore } from 'react'
import { today } from './greenhouse/dates'
import { logFocus } from './focusLog'
import { isChime, play, warmUpSound, type ChimeId, type Direction } from './chimes'
import { themeChime } from './themes'

// The focus timer (FocusTimer, in the nav bar): focus for a while, then a short
// break; after a few rounds, a long one. Each focus session finished ripens a
// tomato. The timer's kept in the app's own storage; the focus it timed goes in
// the garden's focus log (focusLog.ts), by tag. Timed from when the session ends, not by
// counting down, so it's right after the window's been hidden, asleep, or
// reloaded; the main process (main/focus.ts) says when that time comes.

export type Phase = 'focus' | 'short' | 'long'

export const PHASE_NAMES: Record<Phase, string> = {
  focus: 'Focus',
  short: 'Short break',
  long: 'Long break'
}

export interface FocusSettings {
  // How long each lasts, in minutes.
  focus: number
  short: number
  long: number
  // How many focus sessions before a long break.
  rounds: number
  // Whether the next session starts by itself when one ends.
  autoStart: boolean
  // A chime when one ends.
  sound: boolean
  // The chime again every so often (REPEAT_EVERY), until the one that ended is
  // dismissed.
  repeat: boolean
  // Which chime (chimes.ts), or 'theme' for the theme's own.
  chime: ChimeId | 'theme'
}

export const DEFAULT_SETTINGS: FocusSettings = {
  focus: 25,
  short: 5,
  long: 15,
  rounds: 4,
  autoStart: false,
  sound: true,
  repeat: false,
  chime: 'theme'
}

const REPEAT_EVERY = 5_000

// What the minutes can be set to (Settings).
export const LIMITS: Record<'focus' | 'short' | 'long' | 'rounds', [number, number]> = {
  focus: [1, 180],
  short: [1, 60],
  long: [1, 120],
  rounds: [1, 12]
}

export interface FocusState {
  phase: Phase
  // When it ends, while it's running; null while paused, or not started.
  endsAt: number | null
  // Time left (ms) while paused; null if it hasn't started.
  left: number | null
  // How long it lasts (ms), from when it started, so changing the length in
  // Settings only changes the next one. Null if it hasn't started.
  length: number | null
  // The session that just ended, while that's still being shown (it rings until
  // it's dismissed, or something's done with the timer). Null otherwise.
  due: Phase | null
  // What focus is being spent on (one of the log's tags), or null.
  tag: string | null
  // Focus sessions finished since the last long break.
  round: number
  // Tomatoes ripened on `day` (YYYY-MM-DD).
  day: string
  tomatoes: number
}

const START: FocusState = {
  phase: 'focus',
  endsAt: null,
  left: null,
  length: null,
  due: null,
  tag: null,
  round: 0,
  day: '',
  tomatoes: 0
}

interface Store<T> {
  get: () => T
  set: (next: T) => void
  subscribe: (listener: () => void) => () => void
}

// A value kept in localStorage, which components can watch.
function makeStore<T extends object>(key: string, fallback: T, check: (saved: T) => T): Store<T> {
  let value = fallback
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (saved && typeof saved === 'object') value = check({ ...fallback, ...saved })
  } catch {
    // Unreadable: start afresh.
  }
  const listeners = new Set<() => void>()
  return {
    get: (): T => value,
    set: (next: T): void => {
      value = next
      try {
        localStorage.setItem(key, JSON.stringify(next))
      } catch {
        // Not kept past this session.
      }
      listeners.forEach((listener) => listener())
    },
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
}

const clampTo = (value: unknown, [low, high]: [number, number], fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(high, Math.max(low, Math.round(value)))
    : fallback

export function checkSettings(saved: FocusSettings): FocusSettings {
  return {
    focus: clampTo(saved.focus, LIMITS.focus, DEFAULT_SETTINGS.focus),
    short: clampTo(saved.short, LIMITS.short, DEFAULT_SETTINGS.short),
    long: clampTo(saved.long, LIMITS.long, DEFAULT_SETTINGS.long),
    rounds: clampTo(saved.rounds, LIMITS.rounds, DEFAULT_SETTINGS.rounds),
    autoStart: saved.autoStart === true,
    sound: saved.sound !== false,
    repeat: saved.repeat === true,
    chime: isChime(saved.chime) ? saved.chime : 'theme'
  }
}

const settings = makeStore('focus-settings', DEFAULT_SETTINGS, checkSettings)

const state = makeStore('focus-timer', START, (saved) => ({
  ...saved,
  phase: saved.phase in PHASE_NAMES ? saved.phase : 'focus',
  endsAt: typeof saved.endsAt === 'number' ? saved.endsAt : null,
  left: typeof saved.left === 'number' ? saved.left : null,
  length: typeof saved.length === 'number' ? saved.length : null,
  due: saved.due !== null && saved.due in PHASE_NAMES ? saved.due : null,
  tag: typeof saved.tag === 'string' && saved.tag ? saved.tag : null
}))

export const useFocusSettings = (): FocusSettings =>
  useSyncExternalStore(settings.subscribe, settings.get)
export const setFocusSettings = (next: FocusSettings): void => settings.set(checkSettings(next))

export const useFocus = (): FocusState => useSyncExternalStore(state.subscribe, state.get)

// How long `phase` lasts, in ms, by Settings.
export const lengthOf = (phase: Phase): number => settings.get()[phase] * 60_000

// Today's tomatoes (none if the count is from another day).
export const tomatoesToday = (focus: FocusState): number =>
  focus.day === today() ? focus.tomatoes : 0

export function start(): void {
  const now = state.get()
  if (now.endsAt !== null) return
  warmUpSound()
  const length = now.length ?? lengthOf(now.phase)
  state.set({ ...now, endsAt: Date.now() + (now.left ?? length), left: null, length, due: null })
}

export function pause(): void {
  const now = state.get()
  if (now.endsAt === null) return
  state.set({ ...now, endsAt: null, left: Math.max(0, now.endsAt - Date.now()), due: null })
}

// A focus session left before its end: the focus it had so far still goes in the
// log.
function logSoFar(from: FocusState): void {
  if (from.phase !== 'focus' || from.length === null) return
  const left =
    from.endsAt !== null ? Math.max(0, from.endsAt - Date.now()) : (from.left ?? from.length)
  logFocus(from.length - left, from.tag)
}

// Back to the start of this session, stopped.
export function reset(): void {
  logSoFar(state.get())
  state.set({ ...state.get(), endsAt: null, left: null, length: null, due: null })
}

// Straight to `phase`, stopped.
export function choose(phase: Phase): void {
  logSoFar(state.get())
  state.set({ ...state.get(), phase, endsAt: null, left: null, length: null, due: null })
}

// On to the next session without finishing this one: a skipped focus session
// doesn't ripen a tomato.
export function skip(): void {
  logSoFar(state.get())
  state.set({ ...after(state.get(), false, Date.now()), due: null })
}

// What focus is spent on from now (the session running too), or null for nothing.
export const setTag = (tag: string | null): void => state.set({ ...state.get(), tag })

// Stops the ringing for a session that ended.
export function dismiss(): void {
  const now = state.get()
  if (now.due !== null) state.set({ ...now, due: null })
}

// What follows `from`, ended at `at`: its tomato if it was focus and `finished`,
// then the next session, started if Settings says so.
function after(from: FocusState, finished: boolean, at: number): FocusState {
  const { rounds, autoStart } = settings.get()
  const next: FocusState = { ...from, endsAt: null, left: null, length: null }
  if (from.phase === 'focus') {
    if (finished) {
      const day = today()
      next.tomatoes = from.day === day ? from.tomatoes + 1 : 1
      next.day = day
    }
    next.round = from.round + (finished ? 1 : 0)
    next.phase = next.round >= rounds ? 'long' : 'short'
  } else {
    if (from.phase === 'long') next.round = 0
    next.phase = 'focus'
  }
  if (finished && autoStart) {
    next.length = lengthOf(next.phase)
    next.endsAt = at + next.length
  }
  return next
}

// Ends the session running if its time is up: a chime, and it rings until it's
// dismissed; then the next one. True if it did. (Sessions that ended while Arbutus
// was closed end quietly, without either.)
export function finishIfDue(quietly = false): boolean {
  let now = state.get()
  if (now.endsAt === null || now.endsAt > Date.now() + 50) return false
  const ended = now.phase
  // While closed with auto-start on, several may have gone by.
  for (let i = 0; i < 50 && now.endsAt !== null && now.endsAt <= Date.now() + 50; i++) {
    if (now.phase === 'focus' && now.length !== null) logFocus(now.length, now.tag, now.endsAt)
    now = after(now, true, now.endsAt)
  }
  state.set({ ...now, due: quietly ? null : ended })
  if (!quietly && settings.get().sound) chime(ended === 'focus' ? 'down' : 'up')
  return true
}

// What Windows says when the session running ends, if you're in another window.
function messageFor(focus: FocusState): { title: string; body: string } {
  const { phase } = after(focus, true, 0)
  const minutes = settings.get()[phase]
  if (focus.phase === 'focus') {
    return {
      title: 'Focus session done 🍅',
      body: `Time for a ${minutes} minute ${phase === 'long' ? 'long ' : ''}break.`
    }
  }
  return { title: 'Break’s over', body: `Ready for ${minutes} minutes of focus?` }
}

// What the timer says in the app while a session that ended rings (`focus` is
// the session after it).
export function dueMessage(focus: FocusState): { title: string; body: string } {
  const minutes = Math.round((focus.length ?? lengthOf(focus.phase)) / 60_000)
  const next =
    focus.phase === 'focus'
      ? `${minutes} minutes of focus`
      : `a ${minutes} minute ${focus.phase === 'long' ? 'long ' : ''}break`
  return {
    title: focus.due === 'focus' ? 'Focus session done' : 'Break’s over',
    body: focus.endsAt !== null ? `Started ${next}.` : `Time for ${next}.`
  }
}

// The main process keeps the time the session running ends, and says when it comes.
function schedule(): void {
  const now = state.get()
  window.api.scheduleFocus(now.endsAt, messageFor(now))
}

// Started once, when the app loads.
finishIfDue(true)
schedule()
state.subscribe(schedule)
settings.subscribe(schedule)
window.api.onFocusDue(() => finishIfDue())

// The chime chosen in Settings, or the theme's own.
export function chosenChime(chosen = settings.get().chime): ChimeId {
  return chosen === 'theme' ? themeChime(document.documentElement.dataset.theme) : chosen
}

// The chime (chimes.ts): down when a focus session ends, up when a break does.
const chime = (direction: Direction): void => play(chosenChime(), direction)

// While a session that ended is still ringing (not yet dismissed), and Settings
// says so: the chime again every REPEAT_EVERY.
let repeating: ReturnType<typeof setInterval> | null = null
let repeatingFor: Phase | null = null
function repeatChime(): void {
  const { due } = state.get()
  const { sound, repeat } = settings.get()
  const ringing = due !== null && sound && repeat ? due : null
  if (ringing === repeatingFor) return
  if (repeating !== null) clearInterval(repeating)
  repeating = null
  repeatingFor = ringing
  if (ringing === null) return
  repeating = setInterval(() => chime(ringing === 'focus' ? 'down' : 'up'), REPEAT_EVERY)
}
repeatChime()
state.subscribe(repeatChime)
settings.subscribe(repeatChime)
