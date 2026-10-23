import { useState } from 'react'
import type { TreeNode } from '../../shared/types'
import FileTree from './components/FileTree'

function App(): React.JSX.Element {
  const [root, setRoot] = useState<string | null>(null)
  const [tree, setTree] = useState<TreeNode[]>([])
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [content, setContent] = useState('')

  const openGarden = async (): Promise<void> => {
    const chosen = await window.api.openGarden()
    if (!chosen) return
    setRoot(chosen)
    setTree(await window.api.listTree())
    setSelectedPath(null)
    setContent('')
  }

  const selectNote = async (path: string): Promise<void> => {
    setSelectedPath(path)
    setContent(await window.api.readFile(path))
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
        <FileTree nodes={tree} selectedPath={selectedPath} onSelect={selectNote} />
      </aside>
      <main className="content">
        {selectedPath ? <pre>{content}</pre> : <p className="hint">Pick a note.</p>}
      </main>
    </div>
  )
}

export default App
