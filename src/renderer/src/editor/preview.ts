import { syntaxTree } from '@codemirror/language'
import type { Extension, Range } from '@codemirror/state'
import {
  Decoration,
  ViewPlugin,
  type DecorationSet,
  type EditorView,
  type ViewUpdate
} from '@codemirror/view'
import { cursorMoved, pressing } from './pointer'

// Markdown shown as it reads: bold is just bold, without the ** round it, and the
// same for italic, strikethrough, inline code, and the #s before a heading. The
// marks come back where the cursor is (in that bit of formatting, or on that
// heading's line), so they can still be edited, and the file stays plain markdown.
// Links do the same in links.ts.

// The kinds of formatting whose marks hide, and what their marks are called.
const MARKS: Record<string, string> = {
  Emphasis: 'EmphasisMark',
  StrongEmphasis: 'EmphasisMark',
  Strikethrough: 'StrikethroughMark',
  InlineCode: 'CodeMark'
}

const hidden = Decoration.replace({})

function decorate(view: EditorView): DecorationSet {
  const { state } = view
  // With the editor not in use, everything reads finished.
  const near = (from: number, to: number): boolean =>
    view.hasFocus && state.selection.ranges.some((range) => range.from <= to && range.to >= from)
  const hide: Range<Decoration>[] = []
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (node) => {
        const mark = MARKS[node.name]
        if (mark) {
          if (!near(node.from, node.to)) {
            for (const child of node.node.getChildren(mark))
              hide.push(hidden.range(child.from, child.to))
          }
          return undefined
        }
        // "## Heading": the #s and the space after them, unless the cursor's on its line.
        if (node.name === 'HeaderMark' && node.node.parent?.name.startsWith('ATXHeading')) {
          const line = state.doc.lineAt(node.from)
          if (near(line.from, line.to)) return false
          const end = state.sliceDoc(node.to, node.to + 1) === ' ' ? node.to + 1 : node.to
          // Only the opening #s, not closing ones ("## Heading ##").
          if (node.from === line.from + (line.text.length - line.text.trimStart().length)) {
            hide.push(hidden.range(node.from, end))
          }
          return false
        }
        return undefined
      }
    })
  }
  return Decoration.set(hide, true)
}

export const preview: Extension = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet

    constructor(view: EditorView) {
      this.decorations = decorate(view)
    }

    update(update: ViewUpdate): void {
      // Not mid-click (pointer.ts): the marks come back once it's let go.
      if (
        update.docChanged ||
        cursorMoved(update) ||
        update.viewportChanged ||
        (update.focusChanged && !pressing(update.state)) ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      ) {
        this.decorations = decorate(update.view)
      }
    }
  },
  { decorations: (plugin) => plugin.decorations }
)
