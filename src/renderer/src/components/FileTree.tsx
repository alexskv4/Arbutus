import { useState } from 'react'
import type { TreeNode } from '../../../shared/types'
import { seedName, seedVariant } from '../files'
import { CALENDAR } from '../calendar/events'
import { GREENHOUSE } from '../greenhouse/habits'
import NavIcon from './NavIcon'

// The sidebar's view of the garden: plots that open and close, and the seeds in
// them, each drawn the way the garden view draws it in the theme (its tree, or
// dot), so the two look like one garden. Folders open of their own accord to show
// the note or plot that's open.

interface FileTreeProps {
  nodes: TreeNode[]
  // The open note, if one is.
  selectedPath: string | null
  // The plot the garden view is showing, when no note is open.
  currentFolder: string | null
  onSelect: (path: string) => void
}

function FileTree(props: FileTreeProps): React.JSX.Element {
  return (
    <ul className="tree">
      {props.nodes.map((node) => (
        <TreeItem
          key={node.path}
          node={node}
          selectedPath={props.selectedPath}
          currentFolder={props.currentFolder}
          onSelect={props.onSelect}
        />
      ))}
    </ul>
  )
}

function TreeItem({
  node,
  selectedPath,
  currentFolder,
  onSelect
}: Omit<FileTreeProps, 'nodes'> & { node: TreeNode }): React.JSX.Element {
  // Where you are: inside this folder means it opens to show it, unless it's been
  // closed by hand since you got there.
  const here = selectedPath ?? currentFolder
  const [toggled, setToggled] = useState<{ open: boolean; at: string | null } | null>(null)
  const holdsHere = here !== null && here.startsWith(node.path + '/')
  const open = toggled && toggled.at === here ? toggled.open : holdsHere || (toggled?.open ?? false)

  if (node.kind === 'folder') {
    const current = !selectedPath && currentFolder === node.path
    return (
      <li>
        <button
          className={current ? 'tree-row current' : 'tree-row'}
          onClick={() => setToggled({ open: !open, at: here })}
          aria-expanded={open}
        >
          <span className={open ? 'tree-chevron open' : 'tree-chevron'}>
            <NavIcon name="chevron" />
          </span>
          {node.path === GREENHOUSE || node.path === CALENDAR ? (
            <span className="tree-icon">
              <NavIcon name={node.path === GREENHOUSE ? 'greenhouse' : 'calendar'} />
            </span>
          ) : (
            <span className="tree-icon">
              <span className="tree-plot" />
            </span>
          )}
          <span className="tree-name">{node.name}</span>
        </button>
        {open &&
          (node.children?.length ? (
            <FileTree
              nodes={node.children}
              selectedPath={selectedPath}
              currentFolder={currentFolder}
              onSelect={onSelect}
            />
          ) : (
            // Nothing planted in it yet: say so, rather than opening onto nothing.
            <ul className="tree">
              <li className="tree-empty">Empty</li>
            </ul>
          ))}
      </li>
    )
  }

  return (
    <li>
      <button
        className={node.path === selectedPath ? 'tree-row selected' : 'tree-row'}
        onClick={() => onSelect(node.path)}
      >
        <span className="tree-chevron" />
        <span className="tree-icon">
          <span
            className={
              node.kind === 'board'
                ? 'tree-seed board-seed'
                : node.kind === 'ink'
                  ? 'tree-seed ink'
                  : 'tree-seed'
            }
            data-variant={seedVariant(node.path)}
          />
        </span>
        <span className="tree-name">{seedName(node.name)}</span>
      </button>
    </li>
  )
}

export default FileTree
