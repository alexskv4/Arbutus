import type { CSSProperties } from 'react'
import type { TreeNode } from '../../../shared/types'

interface GardenViewProps {
  nodes: TreeNode[]
  onOpen: (path: string) => void
}

// The home screen: every folder is a plot, every note a seed inside it.
function GardenView({ nodes, onOpen }: GardenViewProps): React.JSX.Element {
  if (nodes.length === 0) {
    return <p className="hint">This garden is empty.</p>
  }

  return (
    <div className="garden">
      <Plots nodes={nodes} onOpen={onOpen} />
    </div>
  )
}

function Plots({ nodes, onOpen }: GardenViewProps): React.JSX.Element {
  const folders = nodes.filter((node) => node.kind === 'folder')
  const notes = nodes.filter((node) => node.kind === 'note')

  return (
    <>
      {notes.length > 0 && <Seeds notes={notes} onOpen={onOpen} />}
      {folders.map((folder) => (
        <section key={folder.path} className="plot" data-path={folder.path}>
          <h2 className="plot-name">{folder.name}</h2>
          <div className="plot-bed">
            <Plots nodes={folder.children ?? []} onOpen={onOpen} />
          </div>
        </section>
      ))}
    </>
  )
}

interface SeedsProps {
  notes: TreeNode[]
  onOpen: (path: string) => void
}

function Seeds({ notes, onOpen }: SeedsProps): React.JSX.Element {
  // A roughly square grid, so a plot's area grows with the number of notes in it.
  const columns = Math.ceil(Math.sqrt(notes.length))

  return (
    <div className="seeds" style={{ '--columns': columns } as CSSProperties}>
      {notes.map((note) => {
        const name = note.name.replace(/\.md$/i, '')
        return (
          <button
            key={note.path}
            className="seed"
            data-path={note.path}
            title={name}
            aria-label={name}
            onClick={() => onOpen(note.path)}
          />
        )
      })}
    </div>
  )
}

export default GardenView
