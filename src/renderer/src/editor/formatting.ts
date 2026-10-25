import { EditorSelection, Prec, type Extension, type SelectionRange } from '@codemirror/state'
import { keymap, type Command } from '@codemirror/view'

// The usual formatting keys, writing markdown: Ctrl+B bold, Ctrl+I italic,
// Ctrl+Shift+X strikethrough, Ctrl+E code, Ctrl+K a link. Each wraps what's
// selected, or takes the marks off again if it's already formatted that way. With
// nothing selected it does the word the cursor's in, or, between words, puts the
// marks in with the cursor between them, ready to type.

// How many `char`s run back from `at` (or forward, with `step` 1) in `text`.
function run(text: string, at: number, char: string, step: -1 | 1): number {
  let count = 0
  for (let i = step < 0 ? at - 1 : at; text[i] === char; i += step) count++
  return count
}

// Whether runs of `before` and `after` marks either side mean `mark` is on. Stars
// do double duty: two are bold, one italic, three both.
function marked(mark: string, before: number, after: number): boolean {
  const runs = Math.min(before, after)
  if (mark === '*') return runs % 2 === 1
  return runs >= mark.length
}

function toggle(mark: string): Command {
  return (view) => {
    const { state } = view
    const n = mark.length
    const char = mark[0]
    view.dispatch(
      state.changeByRange((range) => {
        let { from, to } = range
        if (range.empty) {
          const word = state.wordAt(range.head)
          if (word) ({ from, to } = word)
        }
        const text = state.sliceDoc(from, to)
        // The marks selected along with the text: take them off.
        const inside = [run(text, 0, char, 1), run(text, text.length, char, -1)]
        if (text.length > 2 * n && marked(mark, inside[0], inside[1])) {
          return {
            changes: [
              { from, to: from + n },
              { from: to - n, to }
            ],
            range: moved(range, from, to - 2 * n, -n)
          }
        }
        // The marks just outside it: take them off.
        const line = state.doc.lineAt(from)
        const around = line.text
        const start = from - line.from
        const end = to - line.from
        if (
          to <= line.to &&
          marked(mark, run(around, start, char, -1), run(around, end, char, 1))
        ) {
          return {
            changes: [
              { from: from - n, to: from },
              { from: to, to: to + n }
            ],
            range: moved(range, from - n, to - n, -n)
          }
        }
        // Not formatted yet: put the marks round it, keeping it selected (or the
        // cursor where it was in the word).
        return {
          changes: [
            { from, insert: mark },
            { from: to, insert: mark }
          ],
          range: moved(range, from + n, to + n, n)
        }
      })
    )
    return true
  }
}

// What's selected once the marks have gone in or come out: the same text, now at
// `from`...`to`; or a cursor, moved along `by` with the text it was in.
function moved(range: SelectionRange, from: number, to: number, by: number): SelectionRange {
  if (!range.empty) return EditorSelection.range(from, to)
  return EditorSelection.cursor(Math.min(to, Math.max(from, range.head + by)))
}

// Ctrl+K: the selection as a link's text, with the cursor in its (empty) address;
// with nothing selected, an empty link with the cursor in its text.
const link: Command = (view) => {
  view.dispatch(
    view.state.changeByRange((range) => {
      const text = view.state.sliceDoc(range.from, range.to)
      const insert = `[${text}]()`
      const cursor = range.empty ? range.from + 1 : range.from + insert.length - 1
      return {
        changes: { from: range.from, to: range.to, insert },
        range: EditorSelection.cursor(cursor)
      }
    })
  )
  return true
}

export const formatting: Extension = Prec.high(
  keymap.of([
    { key: 'Mod-b', run: toggle('**') },
    { key: 'Mod-i', run: toggle('*') },
    { key: 'Mod-Shift-x', run: toggle('~~') },
    { key: 'Mod-e', run: toggle('`') },
    { key: 'Mod-k', run: link }
  ])
)
