import { useEffect, useState } from 'react'
import type { TreeNode } from '../../shared/types'
import FileTree from './components/FileTree'
import GardenView from './components/GardenView'
import NavBar from './components/NavBar'
import NoteEditor from './components/NoteEditor'
import { zoomBetween } from './zoom'

interface OpenNote {
  path: string
  content: string
}

// '' is the garden root. Returns null if the folder no longer exists.
function findFolder(nodes: TreeNode[], path: string): TreeNode[] | null {
  if (path === '') return nodes
  for (const node of nodes) {
    if (node.kind !== 'folder') continue
    if (node.path === path) return node.children ?? []
    if (path.startsWith(node.path + '/')) return findFolder(node.children ?? [], path)
  }
  return null
}

function App(): React.JSX.Element {
  const [root, setRoot] = useState<string | null>(null)
  const [tree, setTree] = useState<TreeNode[]>([])
  // Path and content are set together, only once the read finishes, so the
  // editor can never show one note's text while saving to another's path.
  const [note, setNote] = useState<OpenNote | null>(null)
  // The plot shown when no note is open. '' is the whole garden.
  const [folder, setFolder] = useState('')

  const showGarden = async (path: string): Promise<void> => {
    setRoot(path)
    setTree(await window.api.listTree())
    setNote(null)
    setFolder('')
  }

  const goToFolder = (path: string): void => {
    if (note) {
      setNote(null)
      setFolder(path)
    } else {
      zoomBetween(folder, path, () => setFolder(path))
    }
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
        <div className="garden-header">
          <button className="garden-name" onClick={() => goToFolder('')} title={root}>
            {root.split(/[\\/]/).pop()}
          </button>
          <button className="garden-switch" onClick={openGarden} title="Open another garden">
            ⇄
          </button>
        </div>
        <FileTree nodes={tree} selectedPath={note?.path ?? null} onSelect={selectNote} />
      </aside>
      <main className="content">
        <NavBar path={note?.path ?? folder} onNavigate={goToFolder} />
        <div className="content-body">
          {note ? (
            <NoteEditor key={note.path} path={note.path} initialContent={note.content} />
          ) : (
            <GardenView
              nodes={findFolder(tree, folder) ?? tree}
              onOpen={selectNote}
              onOpenPlot={goToFolder}
            />
          )}
        </div>
      </main>
    </div>
  )
}

export default App
