// Types shared by main, preload and renderer. Keep this file free of runtime code.

export interface TreeNode {
  name: string
  // Relative to the garden root, always with forward slashes.
  path: string
  kind: 'folder' | 'note'
  children?: TreeNode[]
}

export interface GardenApi {
  // Shows a folder picker. Resolves to the chosen folder, or null if cancelled.
  openGarden: () => Promise<string | null>
  // Reopens the garden from last time. Resolves to null if there isn't one.
  restoreGarden: () => Promise<string | null>
  listTree: () => Promise<TreeNode[]>
  readFile: (path: string) => Promise<string>
  writeFile: (path: string, content: string) => Promise<void>
  // Creates a note (seed) or folder (plot) named `name` inside `folder` ('' is the
  // garden root). Never overwrites. Resolves to the new item's path.
  plant: (folder: string, kind: TreeNode['kind'], name: string) => Promise<string>
}
