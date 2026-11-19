import { useEffect, useMemo, useRef, useState } from 'react'
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { Compartment, EditorSelection } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { blockKeys } from '../editor/blockKeys'
import { blocks } from '../editor/blocks'
import { calloutHelp } from '../editor/calloutHelp'
import { find } from '../editor/find'
import { formatting } from '../editor/formatting'
import { images } from '../editor/images'
import { gardenFacet, links, type GardenAccess } from '../editor/links'
import { latexHelp } from '../editor/latexHelp'
import { math } from '../editor/math'
import { pointer } from '../editor/pointer'
import { preview } from '../editor/preview'
import { slashCommands } from '../editor/slash'
import { taskDialog, tasks } from '../editor/tasks'
import { editorTheme } from '../editor/theme'
import { taskFields, withFields } from '../greenhouse/recurring'
import { useAutosave } from '../useAutosave'
import TaskEditor from './TaskEditor'

interface NoteEditorProps {
  path: string
  initialContent: string
  // The garden, for links to other trees and plots.
  garden: GardenAccess
}

// A note just planted, with nothing written in it yet: its heading and the divider
// under it (garden.ts). It opens with the cursor below them, ready to write.
const NEW_NOTE = /^# [^\n]*\n\n---\n\n$/

// Render with key={path} so switching notes mounts a fresh editor,
// and unmounting flushes any pending save for the old note.
function NoteEditor({ path, initialContent, garden }: NoteEditorProps): React.JSX.Element {
  // CodeMirror always hands back "\n" line endings. Restore the file's own
  // endings on save so we never rewrite a file just because of how it was opened.
  const eol = initialContent.includes('\r\n') ? '\r\n' : '\n'
  const [selection] = useState(() => {
    const text = initialContent.replace(/\r\n/g, '\n')
    return NEW_NOTE.test(text) ? EditorSelection.cursor(text.length) : undefined
  })
  const editor = useRef<ReactCodeMirrorRef>(null)
  // The garden lives in its own slot in the editor's state, so it can be swapped
  // when the garden changes without rebuilding the rest of the editor.
  const [gardenSlot] = useState(() => new Compartment())
  const [initialGarden] = useState(garden)
  // The task whose date and repeat are being set (tasks.ts opens the dialog), by
  // line number, and what the line said then.
  const [editingTask, setEditingTask] = useState<{ line: number; text: string } | null>(null)
  const extensions = useMemo(
    // GitHub Flavored Markdown: task lists, tables, strikethrough, bare links.
    () => [
      markdown({ base: markdownLanguage }),
      EditorView.lineWrapping,
      editorTheme,
      formatting,
      find,
      pointer,
      preview,
      blocks,
      blockKeys,
      calloutHelp,
      math,
      latexHelp,
      tasks,
      taskDialog.of((view, line) => setEditingTask({ line, text: view.state.doc.line(line).text })),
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

  // Puts the task dialog's answer back into the line (or takes the line out), as
  // one edit, so it can be undone.
  const finishTask = (lines: string[] | null): void => {
    const view = editor.current?.view
    const editing = editingTask
    setEditingTask(null)
    if (!view || !editing || lines === null) return
    const line = view.state.doc.line(editing.line)
    if (line.text !== editing.text) return
    view.dispatch(
      lines.length > 0
        ? { changes: { from: line.from, to: line.to, insert: lines.join(view.state.lineBreak) } }
        : { changes: { from: line.from, to: Math.min(line.to + 1, view.state.doc.length) } }
    )
    view.focus()
  }

  const fields = editingTask && taskFields(editingTask.text)

  return (
    <>
      <CodeMirror
        ref={editor}
        className="note-editor"
        value={initialContent}
        selection={selection}
        onChange={(value) => save(eol === '\n' ? value : value.replace(/\n/g, eol))}
        extensions={extensions}
        theme="none"
        basicSetup={{ lineNumbers: false, foldGutter: false }}
        autoFocus
      />
      {editingTask && fields && (
        <TaskEditor
          heading={fields.title ? 'Task' : 'New task'}
          initial={fields}
          onSave={(next) => finishTask([withFields(editingTask.text, next)])}
          onDelete={fields.title ? () => finishTask([]) : undefined}
          onClose={() => finishTask(null)}
        />
      )}
    </>
  )
}

export default NoteEditor
