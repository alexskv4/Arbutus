import { useEffect, useMemo, useRef, useState } from 'react'
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { Compartment } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { images } from '../editor/images'
import { gardenFacet, links, type GardenAccess } from '../editor/links'
import { slashCommands } from '../editor/slash'
import { tasks } from '../editor/tasks'
import { editorTheme } from '../editor/theme'
import { useAutosave } from '../useAutosave'

interface NoteEditorProps {
  path: string
  initialContent: string
  // The garden, for links to other trees and plots.
  garden: GardenAccess
}

// Render with key={path} so switching notes mounts a fresh editor,
// and unmounting flushes any pending save for the old note.
function NoteEditor({ path, initialContent, garden }: NoteEditorProps): React.JSX.Element {
  // CodeMirror always hands back "\n" line endings. Restore the file's own
  // endings on save so we never rewrite a file just because of how it was opened.
  const eol = initialContent.includes('\r\n') ? '\r\n' : '\n'
  const editor = useRef<ReactCodeMirrorRef>(null)
  // The garden lives in its own slot in the editor's state, so it can be swapped
  // when the garden changes without rebuilding the rest of the editor.
  const [gardenSlot] = useState(() => new Compartment())
  const [initialGarden] = useState(garden)
  const extensions = useMemo(
    // GitHub Flavored Markdown: task lists, tables, strikethrough, bare links.
    () => [
      markdown({ base: markdownLanguage }),
      EditorView.lineWrapping,
      editorTheme,
      tasks,
      gardenSlot.of(gardenFacet.of(initialGarden)),
      links(path),
      images(path),
      slashCommands(path)
    ],
    [path, gardenSlot, initialGarden]
  )
  useEffect(() => {
    editor.current?.view?.dispatch({ effects: gardenSlot.reconfigure(gardenFacet.of(garden)) })
  }, [garden, gardenSlot])
  const save = useAutosave(path)

  return (
    <CodeMirror
      ref={editor}
      className="note-editor"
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
