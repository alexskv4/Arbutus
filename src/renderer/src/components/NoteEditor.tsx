import { useEffect, useRef } from 'react'
import CodeMirror from '@uiw/react-codemirror'
import { markdown } from '@codemirror/lang-markdown'
import { EditorView } from '@codemirror/view'

const SAVE_DELAY_MS = 400
const extensions = [markdown(), EditorView.lineWrapping]

interface NoteEditorProps {
  path: string
  initialContent: string
}

// Render with key={path} so switching notes mounts a fresh editor,
// and unmounting flushes any pending save for the old note.
function NoteEditor({ path, initialContent }: NoteEditorProps): React.JSX.Element {
  // CodeMirror always hands back "\n" line endings. Restore the file's own
  // endings on save so we never rewrite a file just because of how it was opened.
  const eol = initialContent.includes('\r\n') ? '\r\n' : '\n'
  const pending = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const flush = (): void => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    if (pending.current === null) return
    const content = eol === '\n' ? pending.current : pending.current.replace(/\n/g, eol)
    pending.current = null
    window.api.writeFile(path, content).catch((error) => console.error('Save failed', error))
  }

  const handleChange = (value: string): void => {
    pending.current = value
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(flush, SAVE_DELAY_MS)
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => flush, [])

  return (
    <CodeMirror
      value={initialContent}
      onChange={handleChange}
      extensions={extensions}
      theme="dark"
      basicSetup={{ lineNumbers: false, foldGutter: false }}
      autoFocus
    />
  )
}

export default NoteEditor
