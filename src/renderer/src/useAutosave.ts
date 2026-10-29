import { useEffect, useRef } from 'react'

const SAVE_DELAY_MS = 400

// The writes still on their way to disk, from every editor.
const writing = new Set<Promise<void>>()

// Resolves once every write started so far has finished (or failed).
export async function saved(): Promise<void> {
  await Promise.allSettled([...writing])
}

// Debounced saving for an editor. Call the returned function with the latest
// content; it's written SAVE_DELAY_MS after the last call, and anything still
// pending is written when the editor unmounts. Render editors with key={path}, so
// switching files unmounts the old one and flushes its save.
export function useAutosave(path: string): (content: string) => void {
  const pending = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const flush = (): void => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    if (pending.current === null) return
    const content = pending.current
    pending.current = null
    const write = window.api
      .writeFile(path, content)
      .catch((error) => console.error('Save failed', error))
      .finally(() => writing.delete(write))
    writing.add(write)
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => flush, [])

  return (content) => {
    pending.current = content
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(flush, SAVE_DELAY_MS)
  }
}
