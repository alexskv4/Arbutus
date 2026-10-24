import { RangeSetBuilder, StateField, type EditorState, type Extension } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import { folderOf, gardenUrl, seedName } from '../files'

// ![alt](src) or ![alt](src "title"). <src> with angle brackets allows spaces.
const IMAGE = /!\[([^\]]*)\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g

// Where an image link points, as something the page can load. Remote images are
// used as-is; anything else is a path relative to the note, served from the garden.
export function imageUrl(notePath: string, src: string): string | null {
  const link = src.replace(/^<|>$/g, '')
  if (/^https:\/\//i.test(link)) return link
  if (/^[a-z][a-z0-9+.-]*:/i.test(link)) return null

  let decoded: string
  try {
    decoded = decodeURI(link)
  } catch {
    decoded = link // A stray % that isn't an escape, like "50%.png".
  }
  const parts = notePath.split('/').slice(0, -1)
  for (const part of decoded.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return gardenUrl(parts.join('/'))
}

class ImageWidget extends WidgetType {
  constructor(
    readonly url: string,
    readonly alt: string
  ) {
    super()
  }

  eq(other: ImageWidget): boolean {
    return other.url === this.url && other.alt === this.alt
  }

  toDOM(): HTMLElement {
    const wrapper = document.createElement('div')
    wrapper.className = 'note-image'
    const image = document.createElement('img')
    image.src = this.url
    image.alt = this.alt
    image.onerror = () => wrapper.classList.add('broken')
    wrapper.append(image)
    return wrapper
  }
}

// Shows each image underneath the line that links it. The text itself is untouched.
function imagePreviews(notePath: string): Extension {
  const build = (state: EditorState): DecorationSet => {
    const builder = new RangeSetBuilder<Decoration>()
    for (let n = 1; n <= state.doc.lines; n++) {
      const line = state.doc.line(n)
      for (const match of line.text.matchAll(IMAGE)) {
        const url = imageUrl(notePath, match[2])
        if (!url) continue
        builder.add(
          line.to,
          line.to,
          Decoration.widget({ widget: new ImageWidget(url, match[1]), block: true, side: 1 })
        )
      }
    }
    return builder.finish()
  }

  return StateField.define<DecorationSet>({
    create: build,
    update: (previews, transaction) =>
      transaction.docChanged ? build(transaction.state) : previews,
    provide: (field) => EditorView.decorations.from(field)
  })
}

// Saves image files next to the note and links each one in at `at`, on its own line.
export async function insertImages(
  view: EditorView,
  notePath: string,
  files: File[],
  at: number
): Promise<void> {
  const folder = folderOf(notePath)
  const noteName = seedName(notePath.split('/').pop()!)
  const links: string[] = []
  for (const file of files) {
    // Pasted screenshots all arrive as "image.png"; name those after the note.
    const name = file.name && file.name !== 'image.png' ? file.name : `${noteName}.png`
    const path = await window.api.attach(folder, name, new Uint8Array(await file.arrayBuffer()))
    const fileName = path.split('/').pop()!
    links.push(`![${fileName.replace(/\.[^.]+$/, '')}](${fileName})`)
  }
  const line = view.state.doc.lineAt(at)
  const before = at > line.from ? '\n' : ''
  const text = before + links.join('\n') + '\n'
  view.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length } })
}

// Pasting or dropping image files saves them next to the note and links them in.
function imageInput(notePath: string): Extension {
  const insert = (view: EditorView, files: File[], at: number): Promise<void> =>
    insertImages(view, notePath, files, at)

  const images = (list: FileList | undefined | null): File[] =>
    [...(list ?? [])].filter((file) => file.type.startsWith('image/'))

  return EditorView.domEventHandlers({
    paste(event, view) {
      const files = images(event.clipboardData?.files)
      if (files.length === 0) return false
      event.preventDefault()
      insert(view, files, view.state.selection.main.head).catch(console.error)
      return true
    },
    drop(event, view) {
      const files = images(event.dataTransfer?.files)
      if (files.length === 0) return false
      event.preventDefault()
      const at = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? view.state.doc.length
      insert(view, files, at).catch(console.error)
      return true
    }
  })
}

export function images(notePath: string): Extension {
  return [imagePreviews(notePath), imageInput(notePath)]
}
