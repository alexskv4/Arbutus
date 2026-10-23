import { useEffect, useState } from 'react'
import type { TreeNode } from '../../shared/types'
import FileTree from './components/FileTree'
import NoteEditor from './components/NoteEditor'

interface OpenNote {
  path: string
  content: string
}

function App(): React.JSX.Element {
  const [root, setRoot] = useState<string | null>(null)
  const [tree, setTree] = useState<TreeNode[]>([])
  // Path and content are set together, only once the read finishes, so the
  // editor can never show one note's text while saving to another's path.
  const [note, setNote] = useState<OpenNote | null>(null)

  const showGarden = async (path: string): Promise<void> => {
    setRoot(path)
    setTree(await window.api.listTree())
    setNote(null)
  }

  const openGarden = async (): Promise<void> => {
    const chosen = await window.api.openGarden()
    if (chosen) await showGarden(chosen)
  }

  useEffect(() => {
    window.api.restoreGarden().then((path) => {
      if (path) showGarden(path)
    })
  }, [])

  const selectNote = async (path: string): Promise<void> => {
    const content = await window.api.readFile(path)
    setNote({ path, content })
  }

  if (!root) {
    return (
      <div className="welcome">
        <button onClick={openGarden}>Open garden</button>
      </div>
    )
  }

  return (
    <div className="layout">
      <aside className="sidebar">
        <button className="garden-name" onClick={openGarden} title={root}>
          {root.split(/[\\/]/).pop()}
        </button>
        <FileTree nodes={tree} selectedPath={note?.path ?? null} onSelect={selectNote} />
      </aside>
      <main className="content">
        {note ? (
          <NoteEditor key={note.path} path={note.path} initialContent={note.content} />
        ) : (
          <p className="hint">Pick a note.</p>
        )}
      </main>
    </div>
  )
}

export default App
