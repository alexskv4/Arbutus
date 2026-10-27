import { syntaxTree } from '@codemirror/language'
import {
  Prec,
  StateField,
  type EditorState,
  type Extension,
  type Range,
  type Transaction
} from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import katex from 'katex'
import { codeSpans, inlineMath, isMathFence, oneLineEquation } from './mathSyntax'
import { pressing, released } from './pointer'

// LaTeX maths, typeset (KaTeX): $…$ in a line, and equations of their own between
// $$ lines (mathSyntax.ts says what counts). Like bold and links (preview.ts),
// the source comes back where the cursor is, to edit; an equation being edited
// shows how it'll look underneath as it's typed. A mistake shows in the theme's
// error colour rather than breaking the note. Never inside code.

class MathWidget extends WidgetType {
  constructor(
    readonly tex: string,
    readonly display: boolean,
    // Shown under an equation being edited, rather than in place of it.
    readonly underneath = false
  ) {
    super()
  }

  eq(other: MathWidget): boolean {
    return (
      other.tex === this.tex &&
      other.display === this.display &&
      other.underneath === this.underneath
    )
  }

  toDOM(view: EditorView): HTMLElement {
    const element: HTMLElement = document.createElement(this.display ? 'div' : 'span')
    if (!this.underneath) {
      // A click puts the cursor in the LaTeX, rather than beside it: just inside the
      // $ (or $$), or at the start of an equation's first line.
      element.addEventListener('mousedown', (event) => {
        if (event.button !== 0) return
        event.preventDefault()
        const at = view.posAtDOM(element)
        const { doc } = view.state
        const line = doc.lineAt(at)
        const anchor = !this.display
          ? at + (doc.sliceString(at, at + 2) === '$$' ? 2 : 1)
          : line.text.trim() === '$$' && line.number < doc.lines
            ? doc.line(line.number + 1).from
            : at + 2
        view.dispatch({ selection: { anchor } })
        view.focus()
      })
    }
    element.className = ['cm-math', this.display && 'display', this.underneath && 'underneath']
      .filter(Boolean)
      .join(' ')
    try {
      katex.render(this.tex, element, {
        displayMode: this.display,
        throwOnError: false,
        errorColor: 'var(--error-text)'
      })
    } catch {
      element.textContent = this.tex
      element.classList.add('broken')
    }
    return element
  }

  // A press on typeset maths is handled above; anything else goes to the editor.
  ignoreEvent(event: Event): boolean {
    return event.type === 'mousedown' && !this.underneath
  }
}

const source = Decoration.mark({ class: 'cm-math-source' })
const sourceLine = Decoration.line({ class: 'cm-math-source-line' })

function inCode(state: EditorState, at: number): boolean {
  for (let node = syntaxTree(state).resolveInner(at, 1); node.parent; node = node.parent) {
    if (/^(FencedCode|CodeBlock|InlineCode|CodeText)$/.test(node.name)) return true
  }
  return false
}

function decorate(state: EditorState): DecorationSet {
  const { doc } = state
  const near = (from: number, to: number): boolean =>
    state.selection.ranges.some((range) => range.from <= to && range.to >= from)
  const found: Range<Decoration>[] = []

  // An equation from line `first` to line `last` (both $$, or one $$…$$ line).
  const equation = (first: number, last: number, tex: string): void => {
    const from = doc.line(first).from
    const to = doc.line(last).to
    if (!near(from, to)) {
      found.push(
        Decoration.replace({ widget: new MathWidget(tex, true), block: true }).range(from, to)
      )
      return
    }
    for (let n = first; n <= last; n++) found.push(sourceLine.range(doc.line(n).from))
    found.push(
      Decoration.widget({ widget: new MathWidget(tex, true, true), block: true, side: 1 }).range(to)
    )
  }

  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n)
    if (inCode(state, line.from)) continue
    if (isMathFence(line.text)) {
      let close = n + 1
      while (close <= doc.lines && !isMathFence(doc.line(close).text)) close++
      if (close <= doc.lines) {
        const tex = doc.sliceString(doc.line(n).to + 1, doc.line(close).from - 1)
        equation(n, close, tex)
        n = close
        continue
      }
    }
    const alone = oneLineEquation(line.text)
    if (alone !== null) {
      equation(n, n, alone)
      continue
    }
    // Inline code in the line, as the parser sees it, isn't maths.
    const code = codeSpans(line.text).filter(([from]) => inCode(state, line.from + from))
    for (const span of inlineMath(line.text, code)) {
      const from = line.from + span.from
      const to = line.from + span.to
      if (inCode(state, from)) continue
      found.push(
        near(from, to)
          ? source.range(from, to)
          : Decoration.replace({ widget: new MathWidget(span.tex, false) }).range(from, to)
      )
    }
  }
  return Decoration.set(found, true)
}

const mathField = StateField.define<DecorationSet>({
  create: decorate,
  update(value, tr: Transaction) {
    // Not mid-click (pointer.ts): the LaTeX shows once it's let go.
    if (
      tr.docChanged ||
      released([tr]) ||
      (!pressing(tr.state) &&
        (!!tr.selection || syntaxTree(tr.startState) !== syntaxTree(tr.state)))
    ) {
      return decorate(tr.state)
    }
    return value
  },
  // Ahead of the other decorations, so maths is drawn whole even where the parser
  // took a * or _ in it for emphasis.
  provide: (field) => Prec.high(EditorView.decorations.from(field))
})

export const math: Extension = mathField
