import { app, dialog, ipcMain, net, protocol, shell } from 'electron'
import { mkdir, readdir, readFile, stat, writeFile } from 'fs/promises'
import { join, relative, resolve, sep } from 'path'
import { pathToFileURL } from 'url'
import type { FoundTask, TreeNode } from '../shared/types'
import { imagesOf, relocate, unlinkedImages } from './reorganize'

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

// The file each kind of seed is stored as, and what a new one starts with. A note:
// its name as a heading, a divider under it, and an empty line to start writing on
// (NoteEditor puts the cursor there). The blank line before the divider keeps it a
// divider everywhere: straight under a line of text, --- can make that a heading.
const SEED_FILES = {
  note: { extension: '.md', initial: (name: string) => `# ${name}\n\n---\n\n` },
  board: { extension: '.canvas', initial: () => '{\n\t"nodes": [],\n\t"edges": []\n}\n' },
  // One blank page, as the renderer's ink.ts writes them.
  ink: {
    extension: '.ink.svg',
    initial: () =>
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<svg xmlns="http://www.w3.org/2000/svg" width="816" height="1056" viewBox="0 0 816 1056">\n' +
      '<g class="page" transform="translate(0 0)">\n' +
      '<rect class="paper" width="816" height="1056" fill="#ffffff"/>\n' +
      '</g>\n' +
      '</svg>\n'
  }
}

async function plant(folder: string, kind: TreeNode['kind'], name: string): Promise<string> {
  const clean = checkName(name)
  const seed = kind === 'folder' ? null : SEED_FILES[kind]
  const base = seed ? clean.replace(new RegExp(`\\${seed.extension}$`, 'i'), '') : clean
  const path = (folder ? folder + '/' : '') + base + (seed?.extension ?? '')
  const full = resolveInGarden(path)
  try {
    // 'wx' and a non-recursive mkdir both fail if something is already there.
    if (seed) await writeFile(full, seed.initial(base), { encoding: 'utf8', flag: 'wx' })
    else await mkdir(full)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error('Something with that name is already planted here.', { cause: error })
    }
    throw error
  }
  return path
}

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif'])

// Saves an image next to a note, under its own name made filename-safe, adding
// -1, -2... rather than ever overwriting. Resolves to the image's garden path.
async function attach(folder: string, fileName: string, data: Uint8Array): Promise<string> {
  const dot = fileName.lastIndexOf('.')
  const extension = dot > 0 ? fileName.slice(dot).toLowerCase() : ''
  if (!IMAGE_EXTENSIONS.has(extension)) throw new Error(`Not an image: ${fileName}`)
  const stem =
    fileName
      .slice(0, dot)
      .replace(/[^\p{L}\p{N}_-]+/gu, '-')
      .replace(/^-+|-+$/g, '') || 'image'

  for (let n = 0; ; n++) {
    const path = (folder ? folder + '/' : '') + (n ? `${stem}-${n}` : stem) + extension
    try {
      await writeFile(resolveInGarden(path), data, { flag: 'wx' })
      return path
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
}

async function move(from: string, to: string): Promise<string> {
  if (!from) throw new Error("The garden itself can't be moved.")
  // Both ends must be inside the garden.
  resolveInGarden(from)
  resolveInGarden(to)
  await relocate(resolveInGarden('.'), from, to)
  return to
}

// garden://file/<path> serves a file from the open garden, so notes can show their
// images without the renderer being allowed to load arbitrary files. Must be
// called before the app is ready. CORS is on so the page can also read images
// (to make small copies of big ones: thumbnails.ts).
export function registerGardenScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'garden',
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
    }
  ])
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
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.ink.svg')) {
      nodes.push({ name: entry.name, path, kind: 'ink', size: (await stat(full)).size })
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      nodes.push({ name: entry.name, path, kind: 'note', size: (await stat(full)).size })
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.canvas')) {
      nodes.push({ name: entry.name, path, kind: 'board', size: (await stat(full)).size })
    }
  }

  // Folders first, then alphabetical.
  return nodes.sort((a, b) =>
    a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'folder' ? -1 : 1
  )
}

// Unticked tasks that are due on a day or come round again (📅 or 🔁, as the
// Obsidian Tasks plugin writes them), and ticked ones marked done on a day (✅), in
// every note in the garden.
const DATED_TASK = /^\s*[-*+] \[ \]\s.*(?:🔁|📅)|^\s*[-*+] \[[xX]\]\s.*✅/u

async function findTasks(root: string, dir: string): Promise<FoundTask[]> {
  const found: FoundTask[] = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      found.push(...(await findTasks(root, full)))
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      const path = relative(root, full).split(sep).join('/')
      const lines = (await readFile(full, 'utf8')).split(/\r?\n/)
      lines.forEach((text, line) => {
        if (DATED_TASK.test(text)) found.push({ path, line, text })
      })
    }
  }
  return found
}

export function registerGardenHandlers(): void {
  ipcMain.handle('garden:open', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Choose a folder for your notes',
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

  ipcMain.handle('garden:tasks', () => {
    const root = resolveInGarden('.')
    return findTasks(root, root)
  })

  ipcMain.handle('garden:read', (_event, path: string) => readFile(resolveInGarden(path), 'utf8'))

  ipcMain.handle('garden:write', (_event, path: string, content: string) =>
    writeFile(resolveInGarden(path), content, 'utf8')
  )

  ipcMain.handle('garden:plant', (_event, folder: string, kind: TreeNode['kind'], name: string) =>
    plant(folder, kind, name)
  )

  ipcMain.handle('garden:attach', (_event, folder: string, fileName: string, data: Uint8Array) =>
    attach(folder, fileName, data)
  )

  // Renaming keeps a seed's .md / .canvas / .ink.svg, and moving keeps the name. Both
  // update links to what moved (reorganize.ts), and resolve to the new path.
  ipcMain.handle('garden:rename', async (_event, path: string, name: string) => {
    const extension = path.match(/\.(md|canvas|ink\.svg)$/i)?.[0] ?? ''
    const base = checkName(name).replace(new RegExp(`\\${extension || '.'}$`, 'i'), '')
    const folder = path.split('/').slice(0, -1).join('/')
    const to = (folder ? folder + '/' : '') + base + extension
    return move(path, to)
  })

  ipcMain.handle('garden:move', (_event, path: string, toFolder: string) =>
    move(path, (toFolder ? toFolder + '/' : '') + path.split('/').pop())
  )

  // To the Recycle Bin, never deleted outright. A note's own images (reorganize.ts:
  // imagesOf) go with it, rather than staying behind unused.
  ipcMain.handle('garden:trash', async (_event, path: string) => {
    if (!path) throw new Error("The garden itself can't be thrown away.")
    const images = await imagesOf(resolveInGarden('.'), path)
    await shell.trashItem(resolveInGarden(path))
    for (const image of images) await shell.trashItem(resolveInGarden(image))
  })

  ipcMain.handle('garden:tidy-images', async (_event, paths: string[]) => {
    for (const image of await unlinkedImages(resolveInGarden('.'), paths)) {
      await shell.trashItem(resolveInGarden(image))
    }
  })

  protocol.handle('garden', async (request) => {
    try {
      const path = decodeURIComponent(new URL(request.url).pathname).replace(/^\//, '')
      const file = await net.fetch(pathToFileURL(resolveInGarden(path)).toString())
      // The app's own page is the only one that ever loads these.
      const headers = new Headers(file.headers)
      headers.set('Access-Control-Allow-Origin', '*')
      return new Response(file.body, { status: file.status, headers })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}
