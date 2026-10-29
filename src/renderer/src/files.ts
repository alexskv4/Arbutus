// Small helpers for garden paths in the renderer.

// A seed's name as people see it: no .md / .canvas on the end.
export function seedName(fileName: string): string {
  return fileName.replace(/\.(md|canvas)$/i, '')
}

// One of four kinds for a seed, fixed by its path, so a theme can draw seeds
// differently (Arborist's pines, oaks, birches and shrubs) and each keeps its look,
// in the garden and the sidebar alike.
export function seedVariant(path: string): number {
  let hash = 0
  for (let i = 0; i < path.length; i++) hash = (hash * 31 + path.charCodeAt(i)) | 0
  return Math.abs(hash) % 4
}

// How grown a seed is, from how much is in it: 0 a sprout (next to nothing yet),
// 1 a sapling, 2 a young tree, 3 fully grown. Each stage stands bigger in the garden.
// Boards are JSON, which takes more bytes for the same amount, so they need more.
const NOTE_GROWTH = [150, 1500, 8000]
const BOARD_GROWTH = [400, 4000, 24000]

export function growth(kind: 'note' | 'board' | 'folder', size = 0): number {
  const stages = kind === 'board' ? BOARD_GROWTH : NOTE_GROWTH
  return stages.filter((least) => size >= least).length
}

export function isBoard(path: string): boolean {
  return path.toLowerCase().endsWith('.canvas')
}

// The folder a garden path sits in. '' is the garden root.
export function folderOf(path: string): string {
  return path.split('/').slice(0, -1).join('/')
}

// A URL the page can load a garden file from (served by the main process).
export function gardenUrl(path: string): string {
  return 'garden://file/' + path.split('/').map(encodeURIComponent).join('/')
}
