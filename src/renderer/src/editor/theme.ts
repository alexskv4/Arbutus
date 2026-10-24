import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'

// The note editor's look, taken entirely from CSS variables (--editor-*, --md-*),
// so it follows whichever theme is active.
const look = EditorView.theme(
  {
    '&': { color: 'var(--editor-text)', backgroundColor: 'transparent' },
    '.cm-scroller': { fontFamily: 'var(--editor-font)', lineHeight: 'var(--editor-line-height)' },
    '.cm-content': { caretColor: 'var(--editor-caret)' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--editor-caret)' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: 'var(--editor-selection)'
    },
    '.cm-activeLine': { backgroundColor: 'var(--editor-active-line)' },
    '.cm-gutters': { display: 'none' }
  },
  { dark: true }
)

// A heading rule for one level. The most specific matching rule wins outright
// (rules don't combine), so each level carries the full heading style.
const heading = { color: 'var(--md-heading)', fontWeight: '700' }

const markdownColours = HighlightStyle.define([
  { tag: tags.heading1, ...heading, fontSize: '1.5em' },
  { tag: tags.heading2, ...heading, fontSize: '1.25em' },
  { tag: tags.heading3, ...heading, fontSize: '1.1em' },
  { tag: tags.heading, ...heading },
  { tag: tags.emphasis, color: 'var(--md-emphasis)', fontStyle: 'italic' },
  { tag: tags.strong, color: 'var(--md-emphasis)', fontWeight: '700' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: [tags.link, tags.url], color: 'var(--md-link)' },
  { tag: tags.monospace, color: 'var(--md-code)', fontFamily: 'ui-monospace, Consolas, monospace' },
  { tag: tags.quote, color: 'var(--md-quote)', fontStyle: 'italic' },
  // The markup itself: # * > ` [ ] and list bullets.
  { tag: [tags.processingInstruction, tags.meta, tags.contentSeparator], color: 'var(--md-mark)' }
])

export const editorTheme: Extension = [look, syntaxHighlighting(markdownColours)]
