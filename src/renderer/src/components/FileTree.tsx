import { useState } from 'react'
import type { TreeNode } from '../../../shared/types'
import { seedName } from '../files'

interface FileTreeProps {
  nodes: TreeNode[]
  selectedPath: string | null
  onSelect: (path: string) => void
}

function FileTree({ nodes, selectedPath, onSelect }: FileTreeProps): React.JSX.Element {
  return (
    <ul className="tree">
      {nodes.map((node) => (
        <TreeItem key={node.path} node={node} selectedPath={selectedPath} onSelect={onSelect} />
      ))}
    </ul>
  )
}

interface TreeItemProps {
  node: TreeNode
  selectedPath: string | null
  onSelect: (path: string) => void
}

function TreeItem({ node, selectedPath, onSelect }: TreeItemProps): React.JSX.Element {
  const [open, setOpen] = useState(false)

  if (node.kind === 'folder') {
    return (
      <li>
        <button className="tree-row" onClick={() => setOpen(!open)}>
          {open ? '▾' : '▸'} {node.name}
        </button>
        {open && node.children && (
          <FileTree nodes={node.children} selectedPath={selectedPath} onSelect={onSelect} />
        )}
      </li>
    )
  }

  return (
    <li>
      <button
        className={node.path === selectedPath ? 'tree-row selected' : 'tree-row'}
        onClick={() => onSelect(node.path)}
      >
        {seedName(node.name)}
      </button>
    </li>
  )
}

export default FileTree
