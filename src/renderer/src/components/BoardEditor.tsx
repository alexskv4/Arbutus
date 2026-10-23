import { useEffect, useMemo, useRef, useState } from 'react'
import { folderOf, gardenUrl, seedName } from '../files'
import { useAutosave } from '../useAutosave'

// A card on a board, as stored in JSON Canvas (jsoncanvas.org). Fields this editor
// doesn't use yet, like colours, are carried through untouched.
interface CanvasNode {
  id: string
  type: string // 'text' | 'file' | 'link' | 'group'
  x: number
  y: number
  width: number
  height: number
  text?: string
  file?: string
  url?: string
  label?: string
  [field: string]: unknown
}

interface CanvasFile {
  nodes?: CanvasNode[]
  edges?: unknown[]
  [field: string]: unknown
}

const IMAGE_FILE = /\.(png|jpe?g|gif|webp|svg|avif)$/i
const MIN_CARD_SIZE = 40
// New images are scaled so their longer side is at most this.
const NEW_IMAGE_SIZE = 320
// Empty space kept around the cards, so there's always room to drag further out.
const MARGIN = 40
const ROOM_TO_GROW = 400

function parse(content: string): CanvasFile | null {
  try {
    const data = JSON.parse(content.trim() || '{}')
    if (typeof data !== 'object' || data === null || Array.isArray(data)) return null
    if (data.nodes !== undefined && !Array.isArray(data.nodes)) return null
    return data
  } catch {
    return null
  }
}

const newId = (): string => crypto.randomUUID().replace(/-/g, '').slice(0, 16)

async function imageSize(file: File): Promise<{ width: number; height: number }> {
  try {
    const bitmap = await createImageBitmap(file)
    const size = { width: bitmap.width, height: bitmap.height }
    bitmap.close()
    return size
  } catch {
    // createImageBitmap can't read every format (SVG, for one).
    return { width: NEW_IMAGE_SIZE, height: NEW_IMAGE_SIZE }
  }
}

interface BoardEditorProps {
  path: string
  initialContent: string
}

// Render with key={path}, like NoteEditor.
function BoardEditor({ path, initialContent }: BoardEditorProps): React.JSX.Element {
  const file = useMemo(() => parse(initialContent), [initialContent])
  if (!file) {
    return <p className="hint">This board isn’t valid JSON Canvas, so it’s been left untouched.</p>
  }
  return <Board path={path} file={file} />
}

function Board({ path, file }: { path: string; file: CanvasFile }): React.JSX.Element {
  const [nodes, setNodes] = useState<CanvasNode[]>(file.nodes ?? [])
  const [selected, setSelected] = useState<string | null>(null)
  const latest = useRef(nodes)
  const surface = useRef<HTMLDivElement>(null)
  const save = useAutosave(path)

  // JSON Canvas allows negative coordinates. Draw relative to the top-left-most
  // card, fixed when the board opens so nothing jumps while you drag.
  const [origin] = useState(() => ({
    x: Math.min(0, ...nodes.map((node) => node.x)) - MARGIN,
    y: Math.min(0, ...nodes.map((node) => node.y)) - MARGIN
  }))

  // Every change goes through here, so it's saved; nothing is written just by opening.
  const update = (change: (nodes: CanvasNode[]) => CanvasNode[]): void => {
    const next = change(latest.current)
    latest.current = next
    setNodes(next)
    save(JSON.stringify({ ...file, nodes: next, edges: file.edges ?? [] }, null, '\t') + '\n')
  }

  // Board coordinates for a point on screen.
  const toBoard = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = surface.current!.getBoundingClientRect()
    return {
      x: Math.round(clientX - rect.left + origin.x),
      y: Math.round(clientY - rect.top + origin.y)
    }
  }

  // Drag a card to move it, or its corner to resize it. Images keep their shape.
  const startGesture = (event: React.PointerEvent, id: string, mode: 'move' | 'resize'): void => {
    if (event.button !== 0) return
    event.stopPropagation()
    setSelected(id)
    const start = latest.current.find((node) => node.id === id)
    if (!start) return
    const keepShape = start.type === 'file' && IMAGE_FILE.test(start.file ?? '')
    const { clientX: x0, clientY: y0 } = event

    const onMove = (move: PointerEvent): void => {
      const dx = Math.round(move.clientX - x0)
      const dy = Math.round(move.clientY - y0)
      update((all) =>
        all.map((node) => {
          if (node.id !== id) return node
          if (mode === 'move') {
            return {
              ...node,
              x: Math.max(origin.x, start.x + dx),
              y: Math.max(origin.y, start.y + dy)
            }
          }
          const width = Math.max(MIN_CARD_SIZE, start.width + dx)
          const height = keepShape
            ? Math.round((width * start.height) / start.width)
            : Math.max(MIN_CARD_SIZE, start.height + dy)
          return { ...node, width, height }
        })
      )
    }
    // Listen on the whole window: the pointer soon leaves a small handle while
    // resizing, and the gesture should carry on wherever it goes.
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  // Saves image files next to the board and adds a card for each, cascading from `at`.
  const addImages = async (files: File[], at: { x: number; y: number }): Promise<void> => {
    const boardName = seedName(path.split('/').pop() ?? 'board')
    const added: CanvasNode[] = []
    for (const [index, image] of files.entries()) {
      // Pasted screenshots all arrive as "image.png"; name those after the board.
      const name = image.name && image.name !== 'image.png' ? image.name : `${boardName}.png`
      const saved = await window.api.attach(
        folderOf(path),
        name,
        new Uint8Array(await image.arrayBuffer())
      )
      const { width, height } = await imageSize(image)
      const scale = Math.min(1, NEW_IMAGE_SIZE / Math.max(width, height))
      added.push({
        id: newId(),
        type: 'file',
        file: saved,
        x: at.x + index * 24,
        y: at.y + index * 24,
        width: Math.max(MIN_CARD_SIZE, Math.round(width * scale)),
        height: Math.max(MIN_CARD_SIZE, Math.round(height * scale))
      })
    }
    update((all) => [...all, ...added])
    setSelected(added.at(-1)?.id ?? null)
  }

  const imagesIn = (list: FileList | undefined | null): File[] =>
    [...(list ?? [])].filter((item) => item.type.startsWith('image/'))

  // Paste anywhere while the board is open: the image lands in the middle of the view.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent): void => {
      const files = imagesIn(event.clipboardData?.files)
      const view = surface.current?.parentElement
      if (files.length === 0 || !view) return
      event.preventDefault()
      const rect = view.getBoundingClientRect()
      const center = toBoard(rect.left + rect.width / 2, rect.top + rect.height / 2)
      addImages(files, {
        x: center.x - NEW_IMAGE_SIZE / 2,
        y: center.y - NEW_IMAGE_SIZE / 2
      }).catch(console.error)
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  })

  // Focus the board so Delete works straight away.
  useEffect(() => surface.current?.focus(), [])

  const right = Math.max(0, ...nodes.map((node) => node.x + node.width)) - origin.x
  const bottom = Math.max(0, ...nodes.map((node) => node.y + node.height)) - origin.y
  // Groups sit behind everything else.
  const ordered = [...nodes].sort((a, b) => Number(b.type === 'group') - Number(a.type === 'group'))

  return (
    <div
      ref={surface}
      className="board"
      tabIndex={0}
      style={{ width: right + ROOM_TO_GROW, height: bottom + ROOM_TO_GROW }}
      onPointerDown={() => setSelected(null)}
      onKeyDown={(event) => {
        if (selected && (event.key === 'Delete' || event.key === 'Backspace')) {
          // Removes the card only; any image file stays in the garden.
          update((all) => all.filter((node) => node.id !== selected))
          setSelected(null)
        }
      }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        const files = imagesIn(event.dataTransfer.files)
        if (files.length === 0) return
        event.preventDefault()
        addImages(files, toBoard(event.clientX, event.clientY)).catch(console.error)
      }}
    >
      {nodes.length === 0 && <p className="board-empty">Drop or paste images here.</p>}
      {ordered.map((node) => {
        const isImage = node.type === 'file' && IMAGE_FILE.test(node.file ?? '')
        return (
          <div
            key={node.id}
            className={[
              'card',
              `card-${node.type}`,
              isImage && 'card-image',
              node.id === selected && 'selected'
            ]
              .filter(Boolean)
              .join(' ')}
            style={{
              left: node.x - origin.x,
              top: node.y - origin.y,
              width: node.width,
              height: node.height
            }}
            onPointerDown={(event) => startGesture(event, node.id, 'move')}
          >
            {isImage ? (
              <img src={gardenUrl(node.file!)} alt="" draggable={false} />
            ) : (
              <div className={node.type === 'text' ? 'card-text' : 'card-label'}>
                {node.text ?? node.label ?? node.url ?? node.file?.split('/').pop()}
              </div>
            )}
            <div
              className="card-resize"
              onPointerDown={(event) => startGesture(event, node.id, 'resize')}
            />
          </div>
        )
      })}
    </div>
  )
}

export default BoardEditor
