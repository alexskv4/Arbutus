import { useEffect, useState } from 'react'
import type { TreeNode } from '../../shared/types'
import BoardEditor from './components/BoardEditor'
import FileTree from './components/FileTree'
import GardenView from './components/GardenView'
import NavBar from './components/NavBar'
import NoteEditor from './components/NoteEditor'
import Settings from './components/Settings'
import { isBoard } from './files'
import { applyTheme, savedTheme } from './themes'
import { retile } from './retile'
import { zoomBetween } from './zoom'

// Whether the sidebar is open is a viewing preference, not garden data,
// so it lives in the app's own storage.
const SIDEBAR_KEY = 'sidebar'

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
  const [sidebarOpen, setSidebarOpen] = useState(
    () => localStorage.getItem(SIDEBAR_KEY) !== 'closed'
  )

  const [settingsOpen, setSettingsOpen] = useState(false)
  const [theme, setTheme] = useState(savedTheme)

  const toggleSidebar = (): void => setSidebarOpen((open) => !open)

  const chooseTheme = (id: string): void => {
    applyTheme(id)
    setTheme(id)
  }

  useEffect(() => {
    localStorage.setItem(SIDEBAR_KEY, sidebarOpen ? 'open' : 'closed')
  }, [sidebarOpen])

  // Ctrl+B toggles the sidebar and Ctrl+, opens settings, as in VS Code.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey)) return
      if (event.key.toLowerCase() === 'b') {
        event.preventDefault()
        toggleSidebar()
      } else if (event.key === ',') {
        event.preventDefault()
        setSettingsOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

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

  // Plants into the plot being viewed. Resolves to the step that shows it, so the
  // caller can tidy up (close its panel) before the garden re-tiles around it.
  const plant = async (kind: TreeNode['kind'], name: string): Promise<() => void> => {
    await window.api.plant(folder, kind, name)
    const next = await window.api.listTree()
    return () => retile(() => setTree(next))
  }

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
      {/* inert while closed, so Tab can't reach the hidden buttons. */}
      <aside className={sidebarOpen ? 'sidebar' : 'sidebar closed'} inert={!sidebarOpen}>
        <div className="sidebar-inner">
          <div className="garden-header">
            <button className="garden-name" onClick={() => goToFolder('')} title={root}>
              {root.split(/[\\/]/).pop()}
            </button>
            <button className="garden-switch" onClick={openGarden} title="Open another garden">
              ⇄
            </button>
          </div>
          <FileTree nodes={tree} selectedPath={note?.path ?? null} onSelect={selectNote} />
        </div>
      </aside>
      <main className="content">
        <NavBar
          path={note?.path ?? folder}
          onNavigate={goToFolder}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={toggleSidebar}
          onPlant={note ? undefined : plant}
          onOpenSettings={() => setSettingsOpen(true)}
        />
        <div className="content-body">
          {note && isBoard(note.path) ? (
            <BoardEditor key={note.path} path={note.path} initialContent={note.content} />
          ) : note ? (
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
      {settingsOpen && (
        <Settings theme={theme} onTheme={chooseTheme} onClose={() => setSettingsOpen(false)} />
      )}
    </div>
  )
}

export default App
