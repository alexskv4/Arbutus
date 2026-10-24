import { useMemo } from 'react'
import CodeMirror from '@uiw/react-codemirror'
import { markdown } from '@codemirror/lang-markdown'
import { EditorView } from '@codemirror/view'
import { images } from '../editor/images'
import { editorTheme } from '../editor/theme'
import { useAutosave } from '../useAutosave'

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
  const extensions = useMemo(
    () => [markdown(), EditorView.lineWrapping, editorTheme, images(path)],
    [path]
  )
  const save = useAutosave(path)

  return (
    <CodeMirror
      value={initialContent}
      onChange={(value) => save(eol === '\n' ? value : value.replace(/\n/g, eol))}
      extensions={extensions}
      theme="none"
      basicSetup={{ lineNumbers: false, foldGutter: false }}
      autoFocus
    />
  )
}

export default NoteEditor
