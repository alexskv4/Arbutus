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
    '.cm-gutters': { display: 'none' },
    // Task checkboxes (.cm-task-box) and links (.cm-md-link) are styled in main.css,
    // because board cards draw them outside the editor too.
    '.cm-task-done': { color: 'var(--editor-task-done)' },
    // Bold, italic, code and links on a done line go grey with it (their own
    // colours would win otherwise); its date chips keep theirs.
    '.cm-task-done :not(.cm-task-chip):not(.cm-task-box)': { color: 'var(--editor-task-done)' },
    // Snippet placeholders (from the slash menu): the one being filled in, and the
    // ones Tab moves on to, so it's clear there's more to fill.
    '.cm-snippetField': {
      borderRadius: '3px',
      backgroundColor: 'var(--editor-selection)',
      outline: '1px dashed var(--editor-snippet-field)'
    },
    '.cm-snippetFieldPosition': {
      borderLeft: '2px dotted var(--editor-snippet-field)'
    },

    // The slash menu (slash.ts), in the theme's panel colours.
    '.cm-tooltip.cm-tooltip-autocomplete': {
      backgroundColor: 'var(--panel-background)',
      border: '1px solid var(--panel-border)',
      borderRadius: 'var(--panel-radius)',
      boxShadow: 'var(--panel-shadow)',
      color: 'var(--editor-text)',
      overflow: 'hidden'
    },
    // As specific as CodeMirror's own rule, which sets a monospace font.
    '.cm-tooltip.cm-tooltip-autocomplete > ul': {
      fontFamily: 'var(--editor-font)',
      maxHeight: '20em',
      minWidth: '240px',
      padding: '4px'
    },
    '.cm-tooltip-autocomplete > ul > li': {
      display: 'flex',
      alignItems: 'center',
      padding: '5px 8px',
      borderRadius: '4px',
      lineHeight: '1.4'
    },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
      backgroundColor: 'var(--ev-c-gray-3)',
      color: 'var(--editor-text)'
    },
    '.cm-completionLabel': { flex: '1' },
    '.cm-completionDetail': {
      marginLeft: '1.5em',
      color: 'var(--ev-c-text-3)',
      fontStyle: 'normal',
      fontFamily: 'ui-monospace, Consolas, monospace',
      fontSize: '0.85em'
    },
    '.cm-completionMatchedText': { textDecoration: 'none', color: 'var(--accent)' },
    '.cm-completionIcon': {
      width: '1.8em',
      marginRight: '0.6em',
      padding: '0',
      opacity: '1',
      color: 'var(--ev-c-text-2)',
      textAlign: 'center',
      fontSize: '0.85em',
      fontWeight: '600'
    },
    '.cm-completionIcon-h1::after': { content: '"H1"' },
    '.cm-completionIcon-h2::after': { content: '"H2"' },
    '.cm-completionIcon-h3::after': { content: '"H3"' },
    '.cm-completionIcon-bullet::after': { content: '"•"' },
    '.cm-completionIcon-number::after': { content: '"1."' },
    '.cm-completionIcon-todo::after': { content: '"☐"' },
    '.cm-completionIcon-quote::after': { content: '"❝"' },
    '.cm-completionIcon-callout::after': { content: '"!"' },
    '.cm-completionIcon-toggle::after': { content: '"▸"' },
    '.cm-completionIcon-code::after': { content: '"{ }"' },
    '.cm-completionIcon-math::after': { content: '"∑"' },
    // LaTeX commands (latexHelp.ts): the typeset symbol stands in for the icon,
    // the command itself in the code font.
    '.cm-completionIcon-latex': { display: 'none' },
    // Callout kinds (calloutHelp.ts): the kind's icon on a chip in its colour.
    '.cm-completionIcon-callout-kind': { display: 'none' },
    '.cm-completionCallout': {
      flex: '0 0 1.6em',
      height: '1.6em',
      marginRight: '0.6em',
      borderRadius: '4px',
      background: 'color-mix(in srgb, var(--callout) 22%, transparent)',
      color: 'var(--callout)',
      fontWeight: '700',
      lineHeight: '1.6em',
      textAlign: 'center'
    },
    // Something written that isn't understood (a callout kind there isn't).
    '.cm-lint-unknown': {
      textDecoration: 'underline wavy var(--error-text)',
      textUnderlineOffset: '3px'
    },
    '.cm-completionLatex': {
      flex: '0 0 3.2em',
      marginRight: '0.6em',
      overflow: 'hidden',
      color: 'var(--editor-text)',
      textAlign: 'center',
      whiteSpace: 'nowrap'
    },
    '.cm-completionLatex .katex': { fontSize: '1.05em' },
    '.cm-completionLatex ~ .cm-completionLabel': {
      fontFamily: 'ui-monospace, Consolas, monospace',
      fontSize: '0.92em'
    },
    '.cm-completionIcon-divider::after': { content: '"—"' },
    '.cm-completionIcon-table::after': { content: '"▦"' },
    '.cm-completionIcon-image::after': { content: '"▣"' },
    '.cm-completionIcon-link::after': { content: '"↗"' },
    '.cm-completionIcon-pagelink::after': { content: '"[["' },
    // The "[[" list: the same shapes as in the garden view.
    '.cm-completionIcon-tree::after': { content: '"●"' },
    '.cm-completionIcon-board::after': { content: '"■"' },
    '.cm-completionIcon-plot::after': { content: '"▢"' },
    '.cm-completionIcon-date::after': { content: '"◷"' }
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
  // Quotes are styled by line (blocks.ts, main.css: .cm-quote), so callouts,
  // which are quotes too, can look like themselves.
  // The markup itself: # * > ` [ ] and list bullets.
  { tag: [tags.processingInstruction, tags.meta, tags.contentSeparator], color: 'var(--md-mark)' }
])

export const editorTheme: Extension = [look, syntaxHighlighting(markdownColours)]
