import { useEffect, useRef } from 'react'

const SAVE_DELAY_MS = 400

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
    window.api.writeFile(path, content).catch((error) => console.error('Save failed', error))
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => flush, [])

  return (content) => {
    pending.current = content
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(flush, SAVE_DELAY_MS)
  }
}
