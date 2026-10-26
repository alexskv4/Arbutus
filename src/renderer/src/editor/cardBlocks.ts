import type { Html, Parent, Root, RootContent } from 'mdast'
import { calloutHead, calloutKind } from './callouts'

// Callouts and toggles in board cards (react-markdown), as the editor draws them
// (blocks.ts): a quote starting "[!kind]" becomes a callout box (one that folds, a
// <details>), and a <details> … </details> written in the markdown becomes a real
// toggle rather than its tags shown as text. A remark plugin.

// A node remark-rehype turns into the element named, with these properties.
const element = (
  tag: string,
  properties: Record<string, unknown>,
  children: RootContent[]
): RootContent =>
  ({
    type: 'paragraph',
    data: { hName: tag, hProperties: properties },
    children
  }) as unknown as RootContent

function callout(quote: Parent): void {
  const paragraph = quote.children[0]
  if (paragraph?.type !== 'paragraph') return
  const text = paragraph.children[0]
  if (text?.type !== 'text') return
  const firstLine = text.value.split('\n')[0]
  const head = calloutHead(firstLine)
  if (!head) return
  const { kind, icon, label } = calloutKind(head.type)
  // The rest of the first paragraph is the start of what's in it.
  text.value = text.value.slice(firstLine.length + 1)
  if (text.value === '') paragraph.children.shift()
  if (paragraph.children.length === 0) quote.children.shift()
  const folds = head.fold !== ''
  const title = element(
    folds ? 'summary' : 'div',
    { className: ['callout-title'], dataIcon: icon },
    [{ type: 'text', value: head.title || label }]
  )
  quote.children.unshift(title as never)
  quote.data = {
    ...quote.data,
    hName: folds ? 'details' : 'div',
    hProperties: {
      className: ['callout', `callout-${kind}`],
      ...(head.fold === '+' && { open: true })
    }
  } as never
}

const DETAILS = /^<details(\s+open)?\s*>\s*(?:<summary>([\s\S]*?)<\/summary>)?\s*$/i

// A <details> from `at` up to its </details>, among `children`: made into one, in place.
function details(children: RootContent[], at: number): void {
  const opening = DETAILS.exec((children[at] as Html).value.trim())
  if (!opening) return
  const end = children.findIndex(
    (child, i) =>
      i > at && child.type === 'html' && child.value.trim().toLowerCase() === '</details>'
  )
  if (end < 0) return
  const summary = element('summary', {}, [{ type: 'text', value: opening[2]?.trim() || 'Details' }])
  const made = element('details', opening[1] ? { open: true } : {}, [
    summary,
    ...children.slice(at + 1, end)
  ])
  children.splice(at, end - at + 1, made)
}

function visit(parent: Parent): void {
  const children = parent.children as RootContent[]
  for (let i = 0; i < children.length; i++) {
    const child = children[i]
    if (child.type === 'html') details(children, i)
    const now = children[i]
    if (now.type === 'blockquote') callout(now)
    if ('children' in now) visit(now as Parent)
  }
}

export function remarkBlocks() {
  return (tree: Root): void => visit(tree)
}
