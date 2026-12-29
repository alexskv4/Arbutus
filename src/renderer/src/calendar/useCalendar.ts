import { useEffect, useMemo, useState } from 'react'
import type { TreeNode } from '../../../shared/types'
import type { Day } from '../greenhouse/dates'
import {
  CALENDAR,
  CATEGORIES_NOTE,
  eventLine,
  isCategoriesNote,
  isMonthNote,
  monthNote,
  parseCategoryColours,
  parseEvents,
  withCategoryColour,
  withEvent,
  withoutEvent,
  type CalendarEvent,
  type Colour,
  type EventFields
} from './events'

// The calendar's events, read from the month notes in the Calendar folder, and the
// ways to change them. Used by the calendar, and by its widget in the greenhouse.

export function calendarNotes(tree: TreeNode[]): string[] {
  const folder = tree.find((node) => node.kind === 'folder' && node.path === CALENDAR)
  return (folder?.children ?? [])
    .filter((node) => node.kind === 'note' && node.path.toLowerCase().endsWith('.md'))
    .map((node) => node.path)
}

export function useCalendar(tree: TreeNode[]): {
  events: CalendarEvent[]
  // The colours chosen for categories (in the Categories note), by name in lower case.
  chosen: Map<string, Colour>
  // Read the notes again (after changing them).
  reload: () => void
} {
  const paths = useMemo(() => calendarNotes(tree), [tree])
  const [texts, setTexts] = useState<Record<string, string>>({})
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let live = true
    Promise.all(paths.map(async (path) => [path, await window.api.readFile(path)] as const))
      .then((read) => live && setTexts(Object.fromEntries(read)))
      .catch(console.error)
    return () => {
      live = false
    }
  }, [paths, version])

  const events = useMemo(
    () =>
      paths.flatMap((path) =>
        texts[path] === undefined || isCategoriesNote(path) ? [] : parseEvents(path, texts[path])
      ),
    [paths, texts]
  )
  const chosen = useMemo(() => {
    const note = paths.find(isCategoriesNote)
    return note && texts[note] !== undefined
      ? parseCategoryColours(texts[note])
      : new Map<string, Colour>()
  }, [paths, texts])
  return { events, chosen, reload: () => setVersion((n) => n + 1) }
}

// Gives a category a colour in the Categories note (null: back to choosing one by
// itself), making the Calendar folder and the note if need be. Resolves to whether
// it made anything new.
export async function setCategoryColour(
  tree: TreeNode[],
  category: string,
  colour: Colour | null
): Promise<boolean> {
  const existing = calendarNotes(tree).find(isCategoriesNote)
  if (existing) {
    const text = await window.api.readFile(existing)
    await window.api.writeFile(existing, withCategoryColour(text, category, colour))
    return false
  }
  if (!colour) return false
  if (!tree.some((node) => node.path === CALENDAR)) {
    await window.api.plant('', 'folder', CALENDAR).catch(() => {})
  }
  const path = await window.api.plant(CALENDAR, 'note', CATEGORIES_NOTE)
  await window.api.writeFile(path, withCategoryColour(`# ${CATEGORIES_NOTE}\n`, category, colour))
  return true
}

// Adds `block` (an event's line, and any notes under it) to its month's note,
// making the Calendar folder and the note if need be. Resolves to whether it made
// anything new (so the garden's contents need reading again).
async function addBlock(tree: TreeNode[], day: Day, block: string[]): Promise<boolean> {
  const existing = calendarNotes(tree).find((path) => isMonthNote(path, day))
  if (existing) {
    await window.api.writeFile(existing, withEvent(await window.api.readFile(existing), block))
    return false
  }
  if (!tree.some((node) => node.path === CALENDAR)) {
    await window.api.plant('', 'folder', CALENDAR).catch(() => {})
  }
  const { name, heading } = monthNote(day)
  const path = await window.api.plant(CALENDAR, 'note', name)
  await window.api.writeFile(path, withEvent(`# ${heading}\n`, block))
  return true
}

export const addEvent = (tree: TreeNode[], fields: EventFields): Promise<boolean> =>
  addBlock(tree, fields.day, [eventLine(fields)])

const CHANGED =
  'That event has changed in its note since it was shown, so it was left alone. Have a look in the note.'

// Rewrites an event as `fields`, keeping the notes under it. Moving it to another
// month moves it (and its notes) to that month's note; one in a note of your own
// in the Calendar folder (say, "Birthdays") stays there.
export async function changeEvent(
  tree: TreeNode[],
  event: CalendarEvent,
  fields: EventFields
): Promise<boolean> {
  const text = await window.api.readFile(event.path)
  const removed = withoutEvent(text, event)
  if (removed.block.length === 0) throw new Error(CHANGED)
  const block = [eventLine(fields), ...removed.block.slice(1)]
  const ofAMonth = /^\d{4}-\d{2}/.test(event.path.split('/').pop() ?? '')
  if (!ofAMonth || isMonthNote(event.path, fields.day)) {
    await window.api.writeFile(event.path, withEvent(removed.text, block))
    return false
  }
  const made = await addBlock(tree, fields.day, block)
  await window.api.writeFile(event.path, removed.text)
  return made
}

// Takes an event (and the notes under it) out of its note.
export async function deleteEvent(event: CalendarEvent): Promise<void> {
  const text = await window.api.readFile(event.path)
  const removed = withoutEvent(text, event)
  if (removed.block.length === 0) throw new Error(CHANGED)
  await window.api.writeFile(event.path, removed.text)
}
