import { app, dialog, ipcMain } from 'electron'
import { mkdir, readdir, readFile, stat, writeFile } from 'fs/promises'
import { join, relative, resolve, sep } from 'path'
import type { TreeNode } from '../shared/types'

let gardenRoot: string | null = null

// App settings live in the OS app-data folder, never inside the garden itself.
const settingsPath = (): string => join(app.getPath('userData'), 'settings.json')

async function loadLastGarden(): Promise<string | null> {
  try {
    const { lastGarden } = JSON.parse(await readFile(settingsPath(), 'utf8'))
    if (typeof lastGarden === 'string' && (await stat(lastGarden)).isDirectory()) return lastGarden
  } catch {
    // No settings yet, or the folder has been moved or deleted.
  }
  return null
}

async function saveLastGarden(path: string): Promise<void> {
  await writeFile(settingsPath(), JSON.stringify({ lastGarden: path }, null, 2), 'utf8')
}

// Every path from the renderer is relative to the garden root. Refuse anything
// that resolves outside it, so the renderer can never reach the rest of the disk.
function resolveInGarden(relPath: string): string {
  if (!gardenRoot) throw new Error('No garden is open')
  const full = resolve(gardenRoot, relPath)
  if (full !== gardenRoot && !full.startsWith(gardenRoot + sep)) {
    throw new Error(`Path is outside the garden: ${relPath}`)
  }
  return full
}

// A name for a new seed or plot: one path segment that's valid on Windows and
// not hidden (hidden names are left out of the garden).
function checkName(name: string): string {
  const clean = name.trim()
  if (!clean) throw new Error('Give it a name first.')
  if (/[\\/:*?"<>|]/.test(clean)) throw new Error('Names can’t contain \\ / : * ? " < > |')
  if (clean.startsWith('.') || clean.endsWith('.')) {
    throw new Error('Names can’t start or end with a dot.')
  }
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(clean)) {
    throw new Error('That name is reserved by Windows.')
  }
  return clean
}

async function plant(folder: string, kind: TreeNode['kind'], name: string): Promise<string> {
  const clean = checkName(name)
  const base = kind === 'note' ? clean.replace(/\.md$/i, '') : clean
  const path = (folder ? folder + '/' : '') + (kind === 'note' ? `${base}.md` : base)
  const full = resolveInGarden(path)
  try {
    // 'wx' and a non-recursive mkdir both fail if something is already there.
    if (kind === 'note') await writeFile(full, `# ${base}\n`, { encoding: 'utf8', flag: 'wx' })
    else await mkdir(full)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error('Something with that name is already planted here.', { cause: error })
    }
    throw error
  }
  return path
}

async function readTree(root: string, dir: string): Promise<TreeNode[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const nodes: TreeNode[] = []

  for (const entry of entries) {
    // Hidden files and folders (.git, .obsidian, .garden) are not part of the garden.
    if (entry.name.startsWith('.')) continue

    const full = join(dir, entry.name)
    const path = relative(root, full).split(sep).join('/')

    if (entry.isDirectory()) {
      nodes.push({ name: entry.name, path, kind: 'folder', children: await readTree(root, full) })
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      nodes.push({ name: entry.name, path, kind: 'note' })
    }
  }

  // Folders first, then alphabetical.
  return nodes.sort((a, b) =>
    a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'folder' ? -1 : 1
  )
}

export function registerGardenHandlers(): void {
  ipcMain.handle('garden:open', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Open garden',
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    gardenRoot = result.filePaths[0]
    await saveLastGarden(gardenRoot)
    return gardenRoot
  })

  ipcMain.handle('garden:restore', async () => {
    // Already open if the renderer just reloaded; otherwise reopen last session's garden.
    gardenRoot ??= await loadLastGarden()
    return gardenRoot
  })

  ipcMain.handle('garden:tree', () => {
    const root = resolveInGarden('.')
    return readTree(root, root)
  })

  ipcMain.handle('garden:read', (_event, path: string) => readFile(resolveInGarden(path), 'utf8'))

  ipcMain.handle('garden:write', (_event, path: string, content: string) =>
    writeFile(resolveInGarden(path), content, 'utf8')
  )

  ipcMain.handle('garden:plant', (_event, folder: string, kind: TreeNode['kind'], name: string) =>
    plant(folder, kind, name)
  )
}
