import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'

// A checkmark centred in a 16×16 square: it spans x 3.5–12.5 and y 4.5–11.5.
const TICK = `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'><path d='M3.5 8.3L6.6 11.5L12.5 4.5' fill='none' stroke='black' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'/></svg>")`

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
    // Task list checkboxes (tasks.ts) and ticked lines.
    '.cm-task-box': {
      position: 'relative',
      display: 'inline-block',
      width: '0.95em',
      height: '0.95em',
      margin: '0 0.45em 0 0.1em',
      verticalAlign: '-0.12em',
      boxSizing: 'border-box',
      border: 'var(--task-border-width) solid var(--task-border)',
      borderRadius: 'var(--task-radius)',
      background: 'var(--task-background)',
      cursor: 'pointer',
      transition: 'background-color 120ms, border-color 120ms'
    },
    '.cm-task-box:hover': { borderColor: 'var(--task-border-hover)' },
    '.cm-task-box[aria-checked="true"]': {
      background: 'var(--task-checked-background)',
      borderColor: 'var(--task-checked-background)'
    },
    // The tick: a checkmark drawn centred in its own square, used as a mask so the
    // theme picks its colour.
    '.cm-task-box[aria-checked="true"]::after': {
      content: '""',
      position: 'absolute',
      inset: '0',
      background: 'var(--task-check)',
      maskImage: TICK,
      maskPosition: 'center',
      maskSize: '100% 100%',
      maskRepeat: 'no-repeat'
    },
    '.cm-task-done': { color: 'var(--editor-task-done)' },
    // Links (links.ts).
    '.cm-md-link': {
      color: 'var(--md-link)',
      textDecoration: 'underline',
      textUnderlineOffset: '0.18em',
      textDecorationThickness: '1px',
      cursor: 'pointer'
    },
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
    '.cm-md-internal': { color: 'var(--md-internal-link)' },
    '.cm-md-broken': {
      color: 'var(--md-broken-link)',
      textDecorationStyle: 'dashed'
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
  { tag: tags.quote, color: 'var(--md-quote)', fontStyle: 'italic' },
  // The markup itself: # * > ` [ ] and list bullets.
  { tag: [tags.processingInstruction, tags.meta, tags.contentSeparator], color: 'var(--md-mark)' }
])

export const editorTheme: Extension = [look, syntaxHighlighting(markdownColours)]
