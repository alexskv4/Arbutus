// Callouts, written the way Obsidian writes them (and GitHub reads the common
// ones): a quote whose first line names a kind, optionally a title, and + or - to
// make it fold (open or closed to begin with).
//
//   > [!warning] Mind the gap
//   > What's in it.
//
// The kinds, and the other names each goes by. Unknown kinds are drawn as notes.

export interface CalloutKind {
  // Its look: callout-<kind> in CSS (main.css, --callout-*).
  kind: string
  // Shown before the title.
  icon: string
  // The title when none is given.
  label: string
  // Whether it's one of the kinds below (an unknown one is drawn as a note).
  known: boolean
}

const KINDS: [string, string, string, string[]][] = [
  ['note', '✎', 'Note', []],
  ['info', 'i', 'Info', []],
  ['abstract', '☰', 'Summary', ['summary', 'tldr']],
  ['todo', '☐', 'To do', []],
  ['tip', '✦', 'Tip', ['hint', 'important']],
  ['success', '✓', 'Done', ['check', 'done']],
  ['question', '?', 'Question', ['help', 'faq']],
  ['warning', '!', 'Warning', ['caution', 'attention']],
  ['failure', '✕', 'Failed', ['fail', 'missing']],
  ['danger', '⚡', 'Danger', ['error']],
  ['bug', '✱', 'Bug', []],
  ['example', '❖', 'Example', []],
  ['quote', '❝', 'Quote', ['cite']]
]

export function calloutKind(written: string): CalloutKind {
  const name = written.toLowerCase()
  const found = KINDS.find(([kind, , , aliases]) => kind === name || aliases.includes(name))
  const [kind, icon, label] = found ?? KINDS[0]
  return { kind, icon, label, known: !!found }
}

// Every name a callout can be given (calloutHelp.ts lists them): each kind, then
// the other names it goes by, saying which kind each is.
export const CALLOUT_NAMES: { name: string; of: CalloutKind; alias: boolean }[] = KINDS.flatMap(
  ([kind, , , aliases]) =>
    [kind, ...aliases].map((name, i) => ({ name, of: calloutKind(kind), alias: i > 0 }))
)

// A callout's first line, read: what kind, how it folds, and its title. Null if the
// line doesn't start a callout. `fold` is '' (doesn't fold), '+' (open) or '-'
// (closed).
export interface CalloutHead {
  type: string
  fold: '' | '+' | '-'
  title: string
}

const HEAD = /^\[!([A-Za-z-]+)\]([+-]?)[ \t]*(.*)$/

// From the text after the quote mark ("[!note]- Title").
export function calloutHead(text: string): CalloutHead | null {
  const match = HEAD.exec(text.trim())
  return match ? { type: match[1], fold: match[2] as CalloutHead['fold'], title: match[3] } : null
}
