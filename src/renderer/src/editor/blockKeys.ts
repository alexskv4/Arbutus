import { Prec, type Extension } from '@codemirror/state'
import { EditorView, keymap, type Command } from '@codemirror/view'

// The arrow keys into blocks drawn in place of their markdown (an equation, a
// table: math.ts, blocks.ts). Left to itself the cursor would jump right over one,
// from the line above it to the line below; instead it steps in, which opens it
// out to edit (on its first line going down, its last going up).

// Where the block drawn in place of lines starts and ends, if one starts at `from`
// (or, with `atEnd`, ends at `to`).
function blockAt(
  view: EditorView,
  at: number,
  atEnd: boolean
): { from: number; to: number } | null {
  const found: { from: number; to: number }[] = []
  for (const source of view.state.facet(EditorView.decorations)) {
    const set = typeof source === 'function' ? source(view) : source
    set.between(at, at, (from, to, decoration) => {
      // A widget drawn as a block in place of some lines.
      if (!decoration.spec.block || !decoration.spec.widget || from === to) return
      if ((atEnd ? to : from) !== at) return
      found.push({ from, to })
      return false
    })
    if (found.length) return found[0]
  }
  return null
}

const step =
  (down: boolean): Command =>
  (view) => {
    const { main } = view.state.selection
    if (!main.empty) return false
    const { doc } = view.state
    const line = doc.lineAt(main.head)
    const next = down ? line.number + 1 : line.number - 1
    if (next < 1 || next > doc.lines) return false
    const target = doc.line(next)
    const block = blockAt(view, down ? target.from : target.to, !down)
    if (!block) return false
    const anchor = down ? block.from : doc.lineAt(block.to).from
    view.dispatch({ selection: { anchor }, scrollIntoView: true })
    return true
  }

export const blockKeys: Extension = Prec.high(
  keymap.of([
    { key: 'ArrowDown', run: step(true) },
    { key: 'ArrowUp', run: step(false) }
  ])
)
