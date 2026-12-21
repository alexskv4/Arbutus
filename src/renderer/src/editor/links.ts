import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete'
import { markdownLanguage } from '@codemirror/lang-markdown'
import { syntaxTree } from '@codemirror/language'
import { Facet, RangeSetBuilder, type EditorState, type Extension } from '@codemirror/state'
import {
  Decoration,
  ViewPlugin,
  type DecorationSet,
  type EditorView,
  type ViewUpdate
} from '@codemirror/view'
import type { TreeNode } from '../../../shared/types'
import { seedName } from '../files'
import { cursorMoved } from './pointer'

// Links shown as links: "[text](url)" reads as just the underlined text, until the
// cursor moves into it and the markdown comes back for editing. Bare URLs are
// underlined too. Ctrl+click (Cmd on a Mac) follows one: web links open in the
// browser; links to other trees, boards or plots open them in the garden.
//
// Garden links are plain relative links, like [Sourdough](../cooking/sourdough.md)
// or [Cooking](../cooking/) for a whole plot, so they work in other markdown tools.
// Typing "[[" offers every tree, board and plot, and writes the link for you.

// What the editor needs from the rest of the app to follow garden links.
export interface GardenAccess {
  tree: TreeNode[]
  open: (path: string) => void
}

// The garden, held in the editor's own state. The app provides it (and replaces it
// when the garden changes) with gardenFacet.of(...).
export const gardenFacet = Facet.define<GardenAccess, GardenAccess>({
  combine: (values) => values[0] ?? { tree: [], open: () => {} }
})

const gardenOf = (state: EditorState): GardenAccess => state.facet(gardenFacet)

type Kind = TreeNode['kind']

// Every item in the garden by path, worked out once per tree.
const lookups = new WeakMap<TreeNode[], Map<string, TreeNode>>()
function itemsOf(tree: TreeNode[]): Map<string, TreeNode> {
  let items = lookups.get(tree)
  if (!items) {
    items = new Map()
    const walk = (nodes: TreeNode[]): void => {
      for (const node of nodes) {
        items!.set(node.path, node)
        walk(node.children ?? [])
      }
    }
    walk(tree)
    lookups.set(tree, items)
  }
  return items
}

const SCHEME = /^[a-z][a-z0-9+.-]*:/i
// Only web and mail links open from the editor.
const OPENABLE = /^(https?:|mailto:)/i

// Where a relative link in `notePath` points, if it's something in the garden.
// ".md", ".canvas" or ".ink.svg" can be left off, as other tools allow.
function resolve(
  notePath: string,
  href: string,
  garden: GardenAccess
): { path: string; kind: Kind } | null {
  let link = href.split('#')[0]
  if (!link || SCHEME.test(link)) return null
  try {
    link = decodeURI(link)
  } catch {
    // A stray % that isn't an escape: use the link as written.
  }
  const parts = link.startsWith('/') ? [] : notePath.split('/').slice(0, -1)
  for (const part of link.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  const path = parts.join('/')
  if (path === '') return { path: '', kind: 'folder' }
  const items = itemsOf(garden.tree)
  for (const candidate of [path, `${path}.md`, `${path}.canvas`, `${path}.ink.svg`]) {
    const item = items.get(candidate)
    if (item) return { path: candidate, kind: item.kind }
  }
  return null
}

// One path segment, safe inside a markdown link: spaces and brackets escaped.
const encodeSegment = (segment: string): string =>
  encodeURIComponent(segment).replace(/\(/g, '%28').replace(/\)/g, '%29')

// The relative link from `notePath` to `target`. Plots end in "/".
function relativeHref(notePath: string, target: string, kind: Kind): string {
  const from = notePath.split('/').slice(0, -1)
  const to = target ? target.split('/') : []
  let common = 0
  while (common < from.length && common < to.length && from[common] === to[common]) common++
  const steps = [...Array(from.length - common).fill('..'), ...to.slice(common)]
  const href = steps.map(encodeSegment).join('/')
  if (kind === 'folder') return href ? `${href}/` : './'
  return href
}

const NAMES: Record<Kind, string> = {
  note: 'Note',
  board: 'Board',
  ink: 'Handwritten note',
  folder: 'Folder'
}

// A web address written without "https://" ("www.example.com", "example.com/page").
const BARE_ADDRESS = /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/\S*)?$/i

// The address a link opens in the browser, if it's a web link: as written, or with
// "https://" added when it was left off.
function webAddress(url: string): string | null {
  if (OPENABLE.test(url)) return url
  if (!SCHEME.test(url) && BARE_ADDRESS.test(url) && !/\.(md|canvas|svg)$/i.test(url)) {
    return `https://${url}`
  }
  return null
}

// How a link in the markdown at `notePath` (a note, or a board's text card) is shown
// and followed: its classes, hover text, and what to open. Shared by the note editor
// and board cards, so links look and behave the same everywhere.
export interface LinkTarget {
  className: string
  title: string
  // The web address to open, or the garden path to go to; null if it leads nowhere.
  web: string | null
  garden: string | null
}

export function linkTarget(notePath: string, url: string, garden: GardenAccess): LinkTarget {
  // Something in the garden first, so a plot called "example.com" still wins.
  const target = resolve(notePath, url, garden)
  if (target) {
    return {
      className: 'cm-md-link cm-md-internal',
      title: `${NAMES[target.kind]}: ${target.path || 'the whole garden'}\nCtrl+click to go there`,
      web: null,
      garden: target.path
    }
  }
  const web = webAddress(url)
  if (web || SCHEME.test(url)) {
    return {
      className: 'cm-md-link',
      title: `${web ?? url}\nCtrl+click to open`,
      web: web && OPENABLE.test(web) ? web : null,
      garden: null
    }
  }
  return {
    className: 'cm-md-link cm-md-broken',
    title: `"${url}" isn't a web address or anything in the garden`,
    web: null,
    garden: null
  }
}

// Follows a link: web links open in the browser (the main process sends new windows
// there), garden links go to that tree, board or plot. False if it leads nowhere.
export function followLink(target: LinkTarget, garden: GardenAccess): boolean {
  if (target.web) window.open(target.web, '_blank')
  else if (target.garden !== null) garden.open(target.garden)
  else return false
  return true
}

function linkMark(notePath: string, url: string, garden: GardenAccess): Decoration {
  const target = linkTarget(notePath, url, garden)
  return Decoration.mark({
    class: target.className,
    attributes: { 'data-href': url, title: target.title }
  })
}

const hidden = Decoration.replace({})

function decorate(view: EditorView, notePath: string, garden: GardenAccess): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  const { state } = view
  const cursorIn = (from: number, to: number): boolean =>
    state.selection.ranges.some((range) => range.from <= to && range.to >= from)

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (node) => {
        // Images have their own preview (images.ts).
        if (node.name === 'Image') return false

        if (node.name === 'Link') {
          const marks = node.node.getChildren('LinkMark')
          const urlNode = node.node.getChild('URL')
          // Only inline links: "[" text "]" "(" url ")".
          if (marks.length < 3 || !urlNode) return false
          const url = state.sliceDoc(urlNode.from, urlNode.to)
          const mark = linkMark(notePath, url, garden)
          const textFrom = marks[0].to
          const textTo = marks[1].from
          if (textTo <= textFrom) return false
          if (cursorIn(node.from, node.to)) {
            // Being edited: all of it shows, and both the text and the URL can be followed.
            builder.add(textFrom, textTo, mark)
            builder.add(urlNode.from, urlNode.to, mark)
          } else {
            builder.add(node.from, textFrom, hidden)
            builder.add(textFrom, textTo, mark)
            builder.add(textTo, node.to, hidden)
          }
          return false
        }

        // A bare https://... (GFM) or <https://...>.
        if (node.name === 'URL') {
          const url = state.sliceDoc(node.from, node.to)
          builder.add(node.from, node.to, linkMark(notePath, url, garden))
        }
        return undefined
      }
    })
  }
  return builder.finish()
}

function followLinks(notePath: string): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet

      constructor(view: EditorView) {
        this.decorations = decorate(view, notePath, gardenOf(view.state))
      }

      update(update: ViewUpdate): void {
        // Also when the garden changes, so a link stops looking broken as soon as
        // what it points to exists.
        // Not mid-click (pointer.ts): a link opens out once it's let go.
        if (
          update.docChanged ||
          cursorMoved(update) ||
          update.viewportChanged ||
          gardenOf(update.startState) !== gardenOf(update.state) ||
          syntaxTree(update.startState) !== syntaxTree(update.state)
        ) {
          this.decorations = decorate(update.view, notePath, gardenOf(update.state))
        }
      }
    },
    {
      decorations: (plugin) => plugin.decorations,
      eventHandlers: {
        mousedown: (event, view) => {
          if (!(event.ctrlKey || event.metaKey)) return false
          const link = (event.target as HTMLElement).closest<HTMLElement>('.cm-md-link')
          const url = link?.dataset.href
          if (!url) return false
          const garden = gardenOf(view.state)
          if (!followLink(linkTarget(notePath, url, garden), garden)) return false
          event.preventDefault()
          return true
        }
      }
    }
  )
}

// "[[": a searchable list of every tree, board and plot; picking one writes a
// relative link to it.
function linkCompletion(notePath: string): Extension {
  const source = (context: CompletionContext): CompletionResult | null => {
    const typed = context.matchBefore(/\[\[[^\]\n]*$/)
    if (!typed) return null
    const options: Completion[] = []
    for (const item of itemsOf(gardenOf(context.state).tree).values()) {
      if (item.path === notePath) continue
      const name = item.kind === 'folder' ? item.name : seedName(item.name)
      const folder = item.path.split('/').slice(0, -1).join('/')
      options.push({
        label: name,
        detail: folder || 'garden',
        type: item.kind === 'folder' ? 'plot' : item.kind === 'board' ? 'board' : 'tree',
        apply: (view, _completion, from, to) => {
          // Replace "[[" and the typed name, and the "]]" auto-closed after it, if any.
          const start = from - 2
          const end = view.state.sliceDoc(to, to + 2) === ']]' ? to + 2 : to
          const text = `[${name}](${relativeHref(notePath, item.path, item.kind)})`
          view.dispatch({
            changes: { from: start, to: end, insert: text },
            selection: { anchor: start + text.length }
          })
        }
      })
    }
    return { from: typed.from + 2, options, validFor: /^[^\]\n]*$/ }
  }
  return markdownLanguage.data.of({ autocomplete: source })
}

// Needs the garden provided alongside, with gardenFacet.of(...).
export function links(notePath: string): Extension {
  return [followLinks(notePath), linkCompletion(notePath)]
}
