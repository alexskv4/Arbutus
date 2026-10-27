import { syntaxTree } from '@codemirror/language'
import { Facet, RangeSetBuilder, type Extension, type Range } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate
} from '@codemirror/view'
import { relativeDay, today } from '../greenhouse/dates'
import { completeLine, markerRanges, uncompleteLine } from '../greenhouse/recurring'
import { cursorMoved, pressing } from './pointer'

// GFM task lists ("- [ ] thing", "- [x] done") drawn with real checkboxes. Ticking one
// only swaps the character between the brackets, so the file stays plain markdown
// (a recurring one also gets its next one added).
//
// A task's due date (📅) and repeat (🔁) are drawn as chips ("Sat 24 Oct", "↻ every
// week"); tapping one, or the "+ date" on a task without either, opens the task
// dialog through `taskDialog`. On the line the cursor is on, the plain text shows,
// so it can still be typed.

// Opens the task dialog for the task on `line` (1-based) of `view`. Given by the
// editor that hosts the dialog (NoteEditor); without it, chips are just for show.
export const taskDialog = Facet.define<
  (view: EditorView, line: number) => void,
  ((view: EditorView, line: number) => void) | null
>({ combine: (handlers) => handlers[0] ?? null })

class ChipWidget extends WidgetType {
  constructor(
    readonly kind: 'due' | 'repeat' | 'add',
    readonly text: string,
    readonly late: boolean
  ) {
    super()
  }

  eq(other: ChipWidget): boolean {
    return other.kind === this.kind && other.text === this.text && other.late === this.late
  }

  toDOM(): HTMLElement {
    const chip = document.createElement('span')
    chip.className = `cm-task-chip ${this.kind}${this.late ? ' late' : ''}`
    chip.setAttribute('role', 'button')
    chip.title = this.kind === 'add' ? 'Give it a date or a repeat' : 'Change the date or repeat'
    chip.textContent = this.text
    return chip
  }

  ignoreEvent(): boolean {
    return false
  }
}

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

// Checkboxes for every task marker in view, a "done" look for ticked lines, and
// chips for due dates and repeats.
function decorate(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  const canEdit = view.state.facet(taskDialog) !== null
  const cursor = view.hasFocus ? view.state.doc.lineAt(view.state.selection.main.head).number : -1
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter: (node) => {
        if (node.name !== 'TaskMarker') return
        const checked = /x/i.test(view.state.sliceDoc(node.from + 1, node.to - 1))
        const line = view.state.doc.lineAt(node.from)
        // Builder ranges must be added in order: the line, the box, then what follows.
        if (checked) builder.add(line.from, line.from, done)
        builder.add(node.from, node.to, Decoration.replace({ widget: new CheckboxWidget(checked) }))
        const { due, repeat } = markerRanges(line.text)
        const chips: Range<Decoration>[] = []
        // The cursor's line shows its markers as text, to type into.
        const asText = line.number === cursor
        if (due && !asText) {
          const late = !checked && due.day < today()
          chips.push(
            Decoration.replace({
              widget: new ChipWidget('due', relativeDay(due.day), late)
            }).range(line.from + due.from, line.from + due.to)
          )
        }
        if (repeat && !asText) {
          const rule = line.text.slice(repeat.from, repeat.to).replace('🔁', '').trim()
          chips.push(
            Decoration.replace({ widget: new ChipWidget('repeat', `↻ ${rule}`, false) }).range(
              line.from + repeat.from,
              line.from + repeat.to
            )
          )
        }
        for (const chip of chips.sort((a, b) => a.from - b.from)) {
          builder.add(chip.from, chip.to, chip.value)
        }
        if (!due && !repeat && !checked && canEdit) {
          builder.add(
            line.to,
            line.to,
            Decoration.widget({ widget: new ChipWidget('add', '+ date', false), side: 1 })
          )
        }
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
      // The cursor moving (or focus coming and going) shows or hides a line's chips.
      // Not mid-click (pointer.ts): the chips change once it's let go.
      if (
        update.docChanged ||
        update.viewportChanged ||
        cursorMoved(update) ||
        (update.focusChanged && !pressing(update.state)) ||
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
        if (target.classList.contains('cm-task-chip')) {
          const open = view.state.facet(taskDialog)
          if (!open) return false
          open(view, view.state.doc.lineAt(view.posAtDOM(target)).number)
          event.preventDefault()
          return true
        }
        if (!target.classList.contains('cm-task-box')) return false
        const at = view.posAtDOM(target)
        const marker = view.state.sliceDoc(at, at + 3)
        if (!/^\[[ xX]\]$/.test(marker)) return false
        // Ticked off as the greenhouse does it (greenhouse/recurring.ts): a recurring
        // task gets its next one on the line above, a dated one is marked done with
        // the date; unticking takes the date off again.
        const line = view.state.doc.lineAt(at)
        const changed =
          marker[1] === ' '
            ? completeLine(line.text, today())?.join(view.state.lineBreak)
            : uncompleteLine(line.text)
        view.dispatch({
          changes: changed
            ? { from: line.from, to: line.to, insert: changed }
            : { from: at + 1, to: at + 2, insert: marker[1] === ' ' ? 'x' : ' ' }
        })
        // Keep focus and the cursor where they were.
        event.preventDefault()
        return true
      }
    }
  }
)

export const tasks: Extension = checkboxes
