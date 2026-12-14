import { useSyncExternalStore } from 'react'

// The pen's widths in handwritten notes (InkEditor): three to pick from in the
// toolbar, at full pressure, in page units; and how much bigger or smaller all
// three are drawn (Settings, Handwriting). A preference of yours, not part of any
// note, so it's kept in the app's own storage. Strokes already drawn keep the
// width they were drawn with.

export const PEN_SIZES = [2, 3.5, 6]

// How far the widths can be scaled: a quarter to four times.
export const MIN_PEN_SCALE = 0.25
export const MAX_PEN_SCALE = 4

const KEY = 'ink-pen-scale'

// In range, and to a whole percent.
const clean = (value: number): number =>
  Math.round(Math.min(MAX_PEN_SCALE, Math.max(MIN_PEN_SCALE, value)) * 100) / 100

function load(): number {
  try {
    const saved = Number(localStorage.getItem(KEY))
    return saved > 0 ? clean(saved) : 1
  } catch {
    return 1
  }
}

let scale = load()
const listeners = new Set<() => void>()

export const usePenScale = (): number =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => scale
  )

export function setPenScale(next: number): void {
  if (!Number.isFinite(next)) return
  scale = clean(next)
  try {
    localStorage.setItem(KEY, String(scale))
  } catch {
    // Not kept past this session.
  }
  listeners.forEach((listener) => listener())
}
