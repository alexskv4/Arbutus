import {
  snippet,
  startCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult
} from '@codemirror/autocomplete'
import { markdownLanguage } from '@codemirror/lang-markdown'
import type { Extension } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { today } from '../greenhouse/dates'
import { insertImages } from './images'
import { inMath } from './latexHelp'
import { taskDialog } from './tasks'

// The slash menu: type "/" at the start of a line or after a space, pick a command,
// and the "/command" is replaced with plain markdown. ${...} in a snippet marks where
// the cursor goes next (Tab moves on to the following one).

interface Command {
  label: string
  // What it inserts, shown beside the label.
  detail: string
  // Icon class (cm-completionIcon-<type>, styled in theme.ts).
  type: string
  // Snippet text, or a custom action for things a snippet can't do.
  insert: string | ((view: EditorView, from: number, to: number) => void)
  // Starts on its own line (headings, lists, blocks); inline commands don't.
  block?: boolean
}

function commands(notePath: string): Command[] {
  return [
    { label: 'Heading 1', detail: '#', type: 'h1', insert: '# ${}', block: true },
    { label: 'Heading 2', detail: '##', type: 'h2', insert: '## ${}', block: true },
    { label: 'Heading 3', detail: '###', type: 'h3', insert: '### ${}', block: true },
    { label: 'Bulleted list', detail: '-', type: 'bullet', insert: '- ${}', block: true },
    { label: 'Numbered list', detail: '1.', type: 'number', insert: '1. ${}', block: true },
    { label: 'To-do', detail: '- [ ]', type: 'todo', insert: '- [ ] ${}', block: true },
    {
      label: 'To-do with a date',
      detail: 'date, repeat',
      type: 'todo',
      block: true,
      // A new task, straight into the task dialog to say what, when and how often.
      // Dated tasks show in the greenhouse (greenhouse/recurring.ts).
      insert: (view, from, to) => {
        view.dispatch({ changes: { from, to, insert: '- [ ] ' }, selection: { anchor: from + 6 } })
        view.state.facet(taskDialog)?.(view, view.state.doc.lineAt(from).number)
      }
    },
    { label: 'Quote', detail: '>', type: 'quote', insert: '> ${}', block: true },
    {
      label: 'Callout',
      detail: '> [!note]',
      type: 'callout',
      // The kind (calloutHelp.ts lists them), a title if wanted, then what's in it.
      insert: '> [!${note}] ${}\n> ${}',
      block: true
    },
    {
      label: 'Toggle',
      detail: '<details>',
      type: 'toggle',
      insert: '<details>\n<summary>${Title}</summary>\n\n${}\n\n</details>',
      block: true
    },
    {
      label: 'Code block',
      detail: '```',
      type: 'code',
      insert: '```${language}\n${}\n```',
      block: true
    },
    { label: 'Equation', detail: '$$', type: 'math', insert: '$$\n${}\n$$', block: true },
    { label: 'Inline maths', detail: '$', type: 'math', insert: '$${}$' },
    { label: 'Divider', detail: '---', type: 'divider', insert: '---\n${}', block: true },
    {
      label: 'Table',
      detail: '| a | b |',
      type: 'table',
      // Numbered fields: two fields with the same name would be edited together.
      insert: '| ${1:Column} | ${2:Column} |\n| --- | --- |\n| ${3} |  |',
      block: true
    },
    {
      label: 'Image',
      detail: 'from a file',
      type: 'image',
      block: true,
      insert: (view, from, to) => {
        view.dispatch({ changes: { from, to, insert: '' } })
        const picker = document.createElement('input')
        picker.type = 'file'
        picker.accept = 'image/*'
        picker.multiple = true
        picker.onchange = () => {
          const files = [...(picker.files ?? [])]
          if (files.length > 0) insertImages(view, notePath, files, from).catch(console.error)
        }
        picker.click()
      }
    },
    {
      label: 'Link to note or folder',
      detail: '[[',
      type: 'pagelink',
      // Opens the "[[" list of everything in the garden (links.ts).
      insert: (view, from, to) => {
        view.dispatch({ changes: { from, to, insert: '[[' }, selection: { anchor: from + 2 } })
        startCompletion(view)
      }
    },
    {
      label: 'Web link',
      detail: '[text](url)',
      type: 'link',
      // Tab moves from the text to the address.
      insert: '[${1:link text}](${2:https://})'
    },
    { label: "Today's date", detail: today(), type: 'date', insert: today() }
  ]
}

function toCompletion(command: Command, index: number): Completion {
  return {
    label: command.label,
    detail: command.detail,
    type: command.type,
    // Keep the list in the order above (headings, lists, blocks, inserts) instead of
    // alphabetical; what you type still ranks first.
    boost: 50 - index,
    apply: (view, completion, from, to) => {
      // `from` is just after the "/"; the slash goes too.
      const start = from - 1
      // Block commands start a fresh line if there's text before them.
      const line = view.state.doc.lineAt(start)
      const needsLine = command.block && view.state.sliceDoc(line.from, start).trim() !== ''
      const lead = needsLine ? '\n' : ''
      if (typeof command.insert === 'function') {
        if (lead) view.dispatch({ changes: { from: start, insert: lead } })
        command.insert(view, start + lead.length, to + lead.length)
      } else {
        snippet(lead + command.insert)(view, completion, start, to)
      }
    }
  }
}

export function slashCommands(notePath: string): Extension {
  const options = commands(notePath).map(toCompletion)
  const source = (context: CompletionContext): CompletionResult | null => {
    // A "/" at the start of the line or after a space, then the filter text.
    const typed = context.matchBefore(/(?:^|\s)\/\w*$/)
    // In maths a / is just a slash ("a / b").
    if (!typed || inMath(context.state, context.pos)) return null
    const slash = typed.text.lastIndexOf('/')
    return { from: typed.from + slash + 1, options, validFor: /^\w*$/ }
  }
  return markdownLanguage.data.of({ autocomplete: source })
}
