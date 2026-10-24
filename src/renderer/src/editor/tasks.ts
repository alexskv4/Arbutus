import { syntaxTree } from '@codemirror/language'
import { RangeSetBuilder, type Extension } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate
} from '@codemirror/view'

// GFM task lists ("- [ ] thing", "- [x] done") drawn with real checkboxes. Ticking one
// only swaps the character between the brackets, so the file stays plain markdown.

class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super()
  }

  eq(other: CheckboxWidget): boolean {
    return other.checked === this.checked
  }

  // A drawn box rather than <input type="checkbox">, so a theme can style every part
  // of it (see --task-* in main.css).
  toDOM(): HTMLElement {
    const box = document.createElement('span')
    box.className = 'cm-task-box'
    box.setAttribute('role', 'checkbox')
    box.setAttribute('aria-checked', String(this.checked))
    box.setAttribute('aria-label', this.checked ? 'Done' : 'Not done')
    return box
  }

  // Let clicks through to the editor's handler below, which edits the text.
  ignoreEvent(): boolean {
    return false
  }
}

const done = Decoration.line({ class: 'cm-task-done' })

// Checkboxes for every task marker in view, and a "done" look for ticked lines.
function decorate(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter: (node) => {
        if (node.name !== 'TaskMarker') return
        const checked = /x/i.test(view.state.sliceDoc(node.from + 1, node.to - 1))
        const line = view.state.doc.lineAt(node.from)
        // Builder ranges must be added in order: the line comes before the marker in it.
        if (checked) builder.add(line.from, line.from, done)
        builder.add(node.from, node.to, Decoration.replace({ widget: new CheckboxWidget(checked) }))
      }
    })
  }
  return builder.finish()
}

const checkboxes = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet

    constructor(view: EditorView) {
      this.decorations = decorate(view)
    }

    update(update: ViewUpdate): void {
      if (
        update.docChanged ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      ) {
        this.decorations = decorate(update.view)
      }
    }
  },
  {
    decorations: (plugin) => plugin.decorations,
    eventHandlers: {
      mousedown: (event, view) => {
        const target = event.target as HTMLElement
        if (!target.classList.contains('cm-task-box')) return false
        const at = view.posAtDOM(target)
        const marker = view.state.sliceDoc(at, at + 3)
        if (!/^\[[ xX]\]$/.test(marker)) return false
        view.dispatch({
          changes: { from: at + 1, to: at + 2, insert: marker[1] === ' ' ? 'x' : ' ' }
        })
        // Keep focus and the cursor where they were.
        event.preventDefault()
        return true
      }
    }
  }
)

export const tasks: Extension = checkboxes
