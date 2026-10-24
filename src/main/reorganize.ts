import { readdir, readFile, rename, stat, writeFile } from 'fs/promises'
import { join } from 'path'

// Moving and renaming things in the garden without breaking anything that points at
// them. Paths here are garden paths: relative to the garden root, with forward slashes.

const SCHEME = /^[a-z][a-z0-9+.-]*:/i

const folderOf = (path: string): string => path.split('/').slice(0, -1).join('/')

// Where `path` ends up after moving `from` to `to` (both files or both folders).
function moved(path: string, from: string, to: string): string {
  if (path === from) return to
  if (path.startsWith(from + '/')) return to + path.slice(from.length)
  return path
}

// A relative link from inside `folder`, as a garden path.
function resolveLink(folder: string, link: string): string {
  const parts = link.startsWith('/') ? [] : folder ? folder.split('/') : []
  for (const part of link.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}

// One path segment, safe inside a markdown link: spaces and brackets escaped.
const encodeSegment = (segment: string): string =>
  encodeURIComponent(segment).replace(/\(/g, '%28').replace(/\)/g, '%29')

// The relative link from inside `folder` to `target`. Plots end in "/".
function relativeLink(folder: string, target: string, isFolder: boolean): string {
  const from = folder ? folder.split('/') : []
  const to = target ? target.split('/') : []
  let common = 0
  while (common < from.length && common < to.length && from[common] === to[common]) common++
  const href = [...Array(from.length - common).fill('..'), ...to.slice(common)]
    .map(encodeSegment)
    .join('/')
  if (isFolder) return href ? `${href}/` : './'
  return href || '.'
}

// ](destination) in links and images; destinations may be wrapped in <...>.
const LINK = /(\]\(\s*)(<[^>\n]*>|[^)\s]+)/g

// Fixes the relative links in markdown at `path` (a note, or a board's text card)
// after `from` moved to `to`: links to what moved, and, if the note or board itself
// moved, links from it to everything else.
function rewriteNote(text: string, path: string, from: string, to: string): string {
  const wasAt = moved(path, to, from)
  return text.replace(LINK, (match, open: string, destination: string) => {
    const raw = destination.startsWith('<') ? destination.slice(1, -1) : destination
    if (!raw || SCHEME.test(raw) || raw.startsWith('#')) return match
    const hashAt = raw.indexOf('#')
    const link = hashAt === -1 ? raw : raw.slice(0, hashAt)
    const anchor = hashAt === -1 ? '' : raw.slice(hashAt)
    let decoded = link
    try {
      decoded = decodeURI(link)
    } catch {
      // A stray % that isn't an escape: use the link as written.
    }
    const target = resolveLink(folderOf(wasAt), decoded)
    const nowTarget = moved(target, from, to)
    if (nowTarget === target && wasAt === path) return match
    return open + relativeLink(folderOf(path), nowTarget, link.endsWith('/')) + anchor
  })
}

// Fixes a board at `path`: file cards keep garden paths, which follow what moved;
// text cards are markdown, whose relative links are fixed like a note's.
function rewriteBoard(text: string, path: string, from: string, to: string): string | null {
  let data: { nodes?: { file?: unknown; text?: unknown }[] }
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  let changed = false
  for (const node of data.nodes ?? []) {
    if (typeof node.file === 'string') {
      const now = moved(node.file, from, to)
      if (now !== node.file) {
        node.file = now
        changed = true
      }
    }
    if (typeof node.text === 'string') {
      const now = rewriteNote(node.text, path, from, to)
      if (now !== node.text) {
        node.text = now
        changed = true
      }
    }
  }
  return changed ? JSON.stringify(data, null, '\t') + '\n' : null
}

// Every note and board in the garden, skipping hidden folders.
async function gardenFiles(root: string, folder = ''): Promise<string[]> {
  const entries = await readdir(join(root, folder), { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const path = folder ? `${folder}/${entry.name}` : entry.name
    if (entry.isDirectory()) files.push(...(await gardenFiles(root, path)))
    else if (/\.(md|canvas)$/i.test(entry.name)) files.push(path)
  }
  return files
}

// Moves or renames `from` to `to` (garden paths, already checked to be inside the
// garden), then updates every note and board that pointed at it. Never overwrites.
// Resolves to how many other files had links updated.
export async function relocate(root: string, from: string, to: string): Promise<number> {
  if (from === to) return 0
  if (to === from || to.startsWith(from + '/')) throw new Error("A plot can't go inside itself.")
  // Windows names ignore case, so a case-only rename is the same file, not a clash.
  if (from.toLowerCase() !== to.toLowerCase()) {
    const taken = await stat(join(root, to)).then(
      () => true,
      () => false
    )
    if (taken) throw new Error('Something with that name is already there.')
  }
  await rename(join(root, from), join(root, to))

  let updated = 0
  for (const path of await gardenFiles(root)) {
    const full = join(root, path)
    const text = await readFile(full, 'utf8')
    const next = path.toLowerCase().endsWith('.md')
      ? rewriteNote(text, path, from, to)
      : rewriteBoard(text, path, from, to)
    if (next !== null && next !== text) {
      await writeFile(full, next, 'utf8')
      if (moved(path, to, from) === path) updated++
    }
  }
  return updated
}
