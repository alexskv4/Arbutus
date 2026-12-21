import { readdir, readFile, rename, stat, writeFile } from 'fs/promises'
import { join } from 'path'

// Moving and renaming things in the garden without breaking anything that points at
// them. Paths here are garden paths: relative to the garden root, with forward slashes.

const SCHEME = /^[a-z][a-z0-9+.-]*:/i
const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif)$/i
// An image that's a handwritten note, not a picture in one.
const INK = /\.ink\.svg$/i

const folderOf = (path: string): string => path.split('/').slice(0, -1).join('/')

// Things moved at once: a note, say, and the images that went with it.
type Moves = { from: string; to: string }[]

// Where `path` ends up after `moves` (each of files, or of folders).
function moved(path: string, moves: Moves): string {
  for (const { from, to } of moves) {
    if (path === from) return to
    if (path.startsWith(from + '/')) return to + path.slice(from.length)
  }
  return path
}

// Where `path` was before `moves`.
const unmoved = (path: string, moves: Moves): string =>
  moved(
    path,
    moves.map(({ from, to }) => ({ from: to, to: from }))
  )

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

// A link as written, taken apart: null for a web address or a link within the page.
function parseLink(raw: string): { link: string; anchor: string; decoded: string } | null {
  if (!raw || SCHEME.test(raw) || raw.startsWith('#')) return null
  const hashAt = raw.indexOf('#')
  const link = hashAt === -1 ? raw : raw.slice(0, hashAt)
  const anchor = hashAt === -1 ? '' : raw.slice(hashAt)
  let decoded = link
  try {
    decoded = decodeURI(link)
  } catch {
    // A stray % that isn't an escape: use the link as written.
  }
  return { link, anchor, decoded }
}

// A relative link `raw` in the file now at `path`, fixed after `moves`: if what it
// points at moved, or the file itself did. `seen` hears of each garden path linked.
function fixLink(
  raw: string,
  path: string,
  moves: Moves,
  seen?: (target: string) => void
): string | null {
  const parsed = parseLink(raw)
  if (!parsed) return null
  const wasAt = unmoved(path, moves)
  const target = resolveLink(folderOf(wasAt), parsed.decoded)
  seen?.(target)
  const nowTarget = moved(target, moves)
  if (nowTarget === target && wasAt === path) return null
  return relativeLink(folderOf(path), nowTarget, parsed.link.endsWith('/')) + parsed.anchor
}

// ](destination) in links and images; destinations may be wrapped in <...>.
const LINK = /(\]\(\s*)(<[^>\n]*>|[^)\s]+)/g

// Fixes the relative links in markdown at `path` (a note, or a board's text card).
function rewriteNote(
  text: string,
  path: string,
  moves: Moves,
  seen?: (target: string) => void
): string {
  return text.replace(LINK, (match, open: string, destination: string) => {
    const wrapped = destination.startsWith('<')
    const raw = wrapped ? destination.slice(1, -1) : destination
    const fixed = fixLink(raw, path, moves, seen)
    return fixed === null ? match : open + (wrapped ? `<${fixed}>` : fixed)
  })
}

// Fixes a board at `path`: file cards keep garden paths, which follow what moved;
// text cards are markdown, whose relative links are fixed like a note's.
function rewriteBoard(
  text: string,
  path: string,
  moves: Moves,
  seen?: (target: string) => void
): string | null {
  let data: { nodes?: { file?: unknown; text?: unknown }[] }
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  let changed = false
  for (const node of data.nodes ?? []) {
    if (typeof node.file === 'string') {
      seen?.(node.file)
      const now = moved(node.file, moves)
      if (now !== node.file) {
        node.file = now
        changed = true
      }
    }
    if (typeof node.text === 'string') {
      const now = rewriteNote(node.text, path, moves, seen)
      if (now !== node.text) {
        node.text = now
        changed = true
      }
    }
  }
  return changed ? JSON.stringify(data, null, '\t') + '\n' : null
}

// <image href="..."> (or xlink:href) in a handwritten note.
const IMAGE_HREF = /(<image\b[^>]*?\s(?:xlink:)?href=")([^"]*)(")/g
const unescapeXml = (text: string): string =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')

// Fixes the image links in a handwritten note at `path`. (relativeLink's links never
// hold &, " or <, so they go in the attribute as they are.)
function rewriteInk(
  text: string,
  path: string,
  moves: Moves,
  seen?: (target: string) => void
): string {
  return text.replace(IMAGE_HREF, (match, open: string, href: string, close: string) => {
    const fixed = fixLink(unescapeXml(href), path, moves, seen)
    return fixed === null ? match : open + fixed + close
  })
}

// The file at `path`, fixed after `moves`; null if there's nothing to change.
function rewrite(
  text: string,
  path: string,
  moves: Moves,
  seen?: (t: string) => void
): string | null {
  const lower = path.toLowerCase()
  const next = lower.endsWith('.md')
    ? rewriteNote(text, path, moves, seen)
    : INK.test(lower)
      ? rewriteInk(text, path, moves, seen)
      : rewriteBoard(text, path, moves, seen)
  return next === null || next === text ? null : next
}

// Every garden path the file at `path` links to.
function linksOf(text: string, path: string): Set<string> {
  const targets = new Set<string>()
  rewrite(text, path, [], (target) => targets.add(target))
  return targets
}

// Every note, board and handwritten note in the garden, skipping hidden folders.
async function gardenFiles(root: string, folder = ''): Promise<string[]> {
  const entries = await readdir(join(root, folder), { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const path = folder ? `${folder}/${entry.name}` : entry.name
    if (entry.isDirectory()) files.push(...(await gardenFiles(root, path)))
    else if (/\.(md|canvas|ink\.svg)$/i.test(entry.name)) files.push(path)
  }
  return files
}

const exists = (full: string): Promise<boolean> =>
  stat(full).then(
    () => true,
    () => false
  )

// The images that belong to the note, board or handwritten note at `path`: ones in
// its own folder that it links to and nothing else in the garden does. (Images
// pasted into it are saved there: garden.ts, attach.) They go where it goes.
export async function imagesOf(root: string, path: string): Promise<string[]> {
  if (!/\.(md|canvas|ink\.svg)$/i.test(path)) return []
  const folder = folderOf(path)
  const own = [...linksOf(await readFile(join(root, path), 'utf8'), path)].filter(
    (target) => folderOf(target) === folder && IMAGE.test(target) && !INK.test(target)
  )
  if (!own.length) return []
  const shared = await linkedFrom(root, path)
  const mine: string[] = []
  for (const image of new Set(own)) {
    if (!shared.has(image) && (await exists(join(root, image)))) mine.push(image)
  }
  return mine
}

// Everything linked from the garden's notes, boards and handwritten notes, but for
// the one at `except`.
async function linkedFrom(root: string, except?: string): Promise<Set<string>> {
  const linked = new Set<string>()
  for (const path of await gardenFiles(root)) {
    if (path === except) continue
    for (const target of linksOf(await readFile(join(root, path), 'utf8'), path)) {
      linked.add(target)
    }
  }
  return linked
}

// Which of `paths` are images that are still there and that nothing links to.
export async function unlinkedImages(root: string, paths: string[]): Promise<string[]> {
  const images = paths.filter((path) => IMAGE.test(path) && !INK.test(path))
  if (!images.length) return []
  const linked = await linkedFrom(root)
  const unlinked: string[] = []
  for (const image of new Set(images)) {
    if (!linked.has(image) && (await exists(join(root, image)))) unlinked.push(image)
  }
  return unlinked
}

// `name` in `folder`, or name-1, name-2... if that's taken.
async function freeName(root: string, folder: string, name: string): Promise<string> {
  const dot = name.lastIndexOf('.')
  const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  for (let n = 0; ; n++) {
    const path = (folder ? folder + '/' : '') + (n ? `${stem}-${n}` : stem) + extension
    if (!(await exists(join(root, path)))) return path
  }
}

// Moves or renames `from` to `to` (garden paths, already checked to be inside the
// garden), then updates every note and board that pointed at it. Never overwrites.
// A note moving to another plot takes its images (imagesOf) along.
// Resolves to how many other files had links updated.
export async function relocate(root: string, from: string, to: string): Promise<number> {
  if (from === to) return 0
  if (to === from || to.startsWith(from + '/')) throw new Error("A folder can't go inside itself.")
  // Windows names ignore case, so a case-only rename is the same file, not a clash.
  if (from.toLowerCase() !== to.toLowerCase() && (await exists(join(root, to)))) {
    throw new Error('Something with that name is already there.')
  }
  const images = folderOf(from) === folderOf(to) ? [] : await imagesOf(root, from)
  await rename(join(root, from), join(root, to))
  const moves: Moves = [{ from, to }]
  for (const image of images) {
    const now = await freeName(root, folderOf(to), image.split('/').pop()!)
    await rename(join(root, image), join(root, now))
    moves.push({ from: image, to: now })
  }

  let updated = 0
  for (const path of await gardenFiles(root)) {
    const full = join(root, path)
    const next = rewrite(await readFile(full, 'utf8'), path, moves)
    if (next !== null) {
      await writeFile(full, next, 'utf8')
      if (unmoved(path, moves) === path) updated++
    }
  }
  return updated
}
