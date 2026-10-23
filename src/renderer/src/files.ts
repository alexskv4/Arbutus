// Small helpers for garden paths in the renderer.

// A seed's name as people see it: no .md / .canvas on the end.
export function seedName(fileName: string): string {
  return fileName.replace(/\.(md|canvas)$/i, '')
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
