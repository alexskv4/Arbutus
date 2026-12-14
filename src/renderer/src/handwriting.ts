import { useSyncExternalStore } from 'react'

// Settings for handwritten notes (InkEditor), from Settings' Handwriting tab:
// how big the pen's widths are, and where the toolbar sits. Preferences of yours,
// not part of any note, so they're kept in the app's own storage.

interface Setting<T> {
  get: () => T
  set: (next: T) => void
  use: () => T
}

// A setting kept in localStorage under `key`, read with `read` (which says what a
// saved value means, or null for one it can't use).
function setting<T>(key: string, fallback: T, read: (saved: string) => T | null): Setting<T> {
  let value = fallback
  try {
    const saved = localStorage.getItem(key)
    if (saved !== null) value = read(saved) ?? fallback
  } catch {
    // Unreadable: the default, then.
  }
  const listeners = new Set<() => void>()
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
  return {
    get: () => value,
    set: (next) => {
      value = next
      try {
        localStorage.setItem(key, String(next))
      } catch {
        // Not kept past this session.
      }
      listeners.forEach((listener) => listener())
    },
    use: () => useSyncExternalStore(subscribe, () => value)
  }
}

// The pen's three widths to pick from in the toolbar, at full pressure, in page
// units; and how much bigger or smaller all three are drawn. Strokes already drawn
// keep the width they were drawn with.
export const PEN_SIZES = [2, 3.5, 6]

// How far the widths can be scaled: a quarter to four times.
export const MIN_PEN_SCALE = 0.25
export const MAX_PEN_SCALE = 4

// In range, and to a whole percent.
const cleanScale = (value: number): number =>
  Math.round(Math.min(MAX_PEN_SCALE, Math.max(MIN_PEN_SCALE, value)) * 100) / 100

const penScale = setting('ink-pen-scale', 1, (saved) =>
  Number(saved) > 0 ? cleanScale(Number(saved)) : null
)

export const usePenScale = penScale.use

export function setPenScale(next: number): void {
  if (Number.isFinite(next)) penScale.set(cleanScale(next))
}

// Where the toolbar sits: along the top or bottom of the note (across), or down
// its left or right side (upright).
export const TOOLBAR_PLACES = ['top', 'bottom', 'left', 'right'] as const
export type ToolbarPlace = (typeof TOOLBAR_PLACES)[number]

const isPlace = (saved: string): saved is ToolbarPlace =>
  TOOLBAR_PLACES.includes(saved as ToolbarPlace)

const toolbarPlace = setting<ToolbarPlace>('ink-toolbar-place', 'bottom', (saved) =>
  isPlace(saved) ? saved : null
)

export const useToolbarPlace = toolbarPlace.use
export const setToolbarPlace = toolbarPlace.set
