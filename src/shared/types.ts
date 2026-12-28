// Types shared by main, preload and renderer. Keep this file free of runtime code.

export interface TreeNode {
  name: string
  // Relative to the garden root, always with forward slashes.
  path: string
  // note: a .md file. board: a .canvas file (JSON Canvas, jsoncanvas.org).
  // ink: a handwritten note, a .ink.svg file (ink.ts).
  kind: 'folder' | 'note' | 'board' | 'ink'
  children?: TreeNode[]
  // Notes, boards and handwritten notes: how big the file is, in bytes. It's what
  // they grow by.
  size?: number
}

// A task line found in a note: which note, which line (from 0), and the line itself.
export interface FoundTask {
  path: string
  line: number
  text: string
}

export interface GardenApi {
  // Shows a folder picker. Resolves to the chosen folder, or null if cancelled.
  openGarden: () => Promise<string | null>
  // Reopens the garden from last time. Resolves to null if there isn't one.
  restoreGarden: () => Promise<string | null>
  listTree: () => Promise<TreeNode[]>
  // Every unticked task with a due date (📅) or a repeat (🔁), and every ticked one
  // with the day it was done (✅), in every note.
  findTasks: () => Promise<FoundTask[]>
  readFile: (path: string) => Promise<string>
  writeFile: (path: string, content: string) => Promise<void>
  // Creates a note or board (seeds) or a folder (plot) named `name` inside `folder`
  // ('' is the garden root). Never overwrites. Resolves to the new item's path.
  plant: (folder: string, kind: TreeNode['kind'], name: string) => Promise<string>
  // Saves an image into `folder` (next to a note). Never overwrites: a clashing
  // name gets -1, -2... Resolves to the saved image's path.
  attach: (folder: string, fileName: string, data: Uint8Array) => Promise<string>
  // Rename or move a seed or plot, updating every link that pointed at it. Never
  // overwrites. Resolves to its new path.
  rename: (path: string, name: string) => Promise<string>
  move: (path: string, toFolder: string) => Promise<string>
  // To the Recycle Bin, with a note's own images.
  trash: (path: string) => Promise<void>
  // Of these images (ones a note used to link), puts the ones nothing in the garden
  // links any more in the Recycle Bin.
  tidyImages: (paths: string[]) => Promise<void>
  // The focus timer's end: when the session running ends (ms since 1970), or null
  // if none is, and what to tell you then if Arbutus isn't the window in front.
  scheduleFocus: (at: number | null, message: { title: string; body: string }) => void
  // Calls `listener` when that time comes. Returns a function that stops it.
  onFocusDue: (listener: () => void) => () => void
  // Colours the window's own buttons (minimise, maximise, close) to match the
  // theme: the bar behind them, and the symbols.
  setTitleBarColors: (color: string, symbolColor: string) => void
  // Arbutus's licence (the GPL) and the notices of the open-source software in it,
  // for Settings > About. Null for either that isn't there (as in development).
  licenses: () => Promise<{ license: string | null; notices: string | null }>
}
