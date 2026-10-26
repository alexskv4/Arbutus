import {
  autocompletion,
  completionStatus,
  hasNextSnippetField,
  nextSnippetField,
  startCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult
} from '@codemirror/autocomplete'
import { markdownLanguage } from '@codemirror/lang-markdown'
import type { EditorState, Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { CALLOUT_NAMES } from './callouts'

// Help with callouts: with the cursor at a callout's kind ("> [!" typed, or /callout
// leaving "note" highlighted to type over), a list of every kind (callouts.ts), each
// beside its icon in its own colour, and the other names it goes by. Picking one
// finishes the "[!kind] " for you.

interface CalloutCompletion extends Completion {
  kind: string
  icon: string
}

const OPTIONS: CalloutCompletion[] = CALLOUT_NAMES.map(({ name, of, alias }) => ({
  label: name,
  detail: alias ? `same as ${of.kind}` : of.label,
  type: 'callout-kind',
  // The kinds themselves before the other names for them.
  boost: alias ? -1 : 0,
  kind: of.kind,
  icon: of.icon,
  apply: (view: EditorView, _completion: Completion, from: number, to: number) => {
    // Filling in /callout's snippet: the kind goes in its place, and on to the
    // title's (Tab goes on from there to what's in it).
    if (view.state.sliceDoc(to, to + 1) === ']' && hasNextSnippetField(view.state)) {
      view.dispatch({ changes: { from, to, insert: name } })
      nextSnippetField(view)
      return
    }
    // Typed by hand: up to and past the "]" (and its space), there yet or not.
    const after = view.state.sliceDoc(to, to + 2)
    const closing = after.startsWith(']') ? (after[1] === ' ' ? 2 : 1) : 0
    const insert = `${name}] `
    view.dispatch({
      changes: { from, to: to + closing, insert },
      selection: { anchor: from + insert.length }
    })
  }
}))

function render(completion: Completion): Node | null {
  if (completion.type !== 'callout-kind') return null
  const { kind, icon } = completion as CalloutCompletion
  const chip = document.createElement('span')
  chip.className = `cm-completionCallout callout-${kind}`
  chip.textContent = icon
  return chip
}

// "[!" at the start of a quote's line, then the kind so far.
const BEFORE_KIND = /^\s*(?:>\s*)+\[![A-Za-z-]*$/

// Whether the selection is where a callout's kind goes: the cursor anywhere in it
// (just after the "[!", say), or the kind highlighted, as /callout leaves it.
function atKind(state: EditorState): boolean {
  const { from, to } = state.selection.main
  const line = state.doc.lineAt(from)
  if (to > line.to) return false
  return (
    BEFORE_KIND.test(line.text.slice(0, from - line.from)) &&
    /^[A-Za-z-]*$/.test(state.sliceDoc(from, to))
  )
}

function source(context: CompletionContext): CompletionResult | null {
  const selection = context.state.selection.main
  if (!selection.empty) {
    // A kind highlighted, to be typed over: every kind, not just ones like it.
    if (!atKind(context.state)) return null
    return { from: selection.from, to: selection.to, options: OPTIONS, filter: false }
  }
  const typed = context.matchBefore(BEFORE_KIND)
  if (!typed) return null
  const from = typed.from + typed.text.lastIndexOf('!') + 1
  return { from, options: OPTIONS, validFor: /^[A-Za-z-]*$/ }
}

// The list opens as soon as the cursor gets to the kind, not only once something's
// typed there. (Moving within it, or closing the list with Escape, leaves it be.)
const openAtKind = EditorView.updateListener.of((update) => {
  if (!update.selectionSet || !update.view.hasFocus) return
  if (completionStatus(update.state) !== null || !atKind(update.state)) return
  if (atKind(update.startState) && !update.docChanged) return
  // Not during this update: once it's done.
  setTimeout(() => {
    if (completionStatus(update.view.state) === null && atKind(update.view.state)) {
      startCompletion(update.view)
    }
  })
})

export const calloutHelp: Extension = [
  markdownLanguage.data.of({ autocomplete: source }),
  autocompletion({ addToOptions: [{ render, position: 20 }] }),
  openAtKind
]
