import { syntaxTree } from '@codemirror/language'
import {
  Prec,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
  type Transaction
} from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import { calloutHead, calloutKind } from './callouts'
import { pressing, released } from './pointer'

// Blocks drawn as they read, like the inline formatting in preview.ts: quotes with
// a bar down the side; callouts (callouts.ts) as tinted boxes with an icon and
// title; toggles (<details>) and folding callouts opening and closing from their
// header; code blocks in a box; dividers as a line; bullets as dots; tables as
// tables. A line shows its markdown again when the cursor's on it (a table or a
// closed fold, when the cursor's anywhere in it), so it can be edited. Opening or
// closing a fold only changes how the note looks, never the file.

// Folds opened or closed by hand, by where their block starts: the opposite of
// how each starts out.
const toggleFold = StateEffect.define<number>({ map: (at, mapping) => mapping.mapPos(at) })

const flipped = StateField.define<ReadonlySet<number>>({
  create: () => new Set(),
  update(value, tr) {
    let next = tr.docChanged ? new Set([...value].map((at) => tr.changes.mapPos(at))) : value
    for (const effect of tr.effects) {
      if (!effect.is(toggleFold)) continue
      next = new Set(next)
      if (next.has(effect.value)) (next as Set<number>).delete(effect.value)
      else (next as Set<number>).add(effect.value)
    }
    return next
  }
})

// The header of a callout or toggle: an arrow if it folds, its icon, and its
// label (when there's no title of its own to show).
class HeaderWidget extends WidgetType {
  constructor(
    readonly fold: 'callout' | 'details',
    // Where its block starts (what toggleFold is told).
    readonly at: number,
    // Undefined when it doesn't fold.
    readonly open: boolean | undefined,
    readonly icon: string,
    readonly label: string,
    // A whole line of its own (a toggle's), rather than the start of one.
    readonly block: boolean
  ) {
    super()
  }

  eq(other: HeaderWidget): boolean {
    return (
      other.fold === this.fold &&
      other.at === this.at &&
      other.open === this.open &&
      other.icon === this.icon &&
      other.label === this.label &&
      other.block === this.block
    )
  }

  toDOM(view: EditorView): HTMLElement {
    const header = document.createElement(this.block ? 'div' : 'span')
    header.className = `cm-fold-header cm-${this.fold}-header`
    header.dataset.fold = this.fold
    if (this.open !== undefined) {
      header.setAttribute('role', 'button')
      header.setAttribute('aria-expanded', String(this.open))
      header.title = this.open ? 'Fold it away' : 'Open it'
      const arrow = document.createElement('span')
      arrow.className = this.open ? 'cm-fold-arrow open' : 'cm-fold-arrow'
      arrow.textContent = '›'
      header.append(arrow)
      header.addEventListener('mousedown', (event) => {
        event.preventDefault()
        view.dispatch({ effects: toggleFold.of(this.at) })
      })
    }
    if (this.icon) {
      const icon = document.createElement('span')
      icon.className = 'cm-callout-icon'
      icon.textContent = this.icon
      header.append(icon)
    }
    if (this.label) {
      const label = document.createElement('span')
      label.className = 'cm-fold-label'
      label.textContent = this.label
      header.append(label)
    }
    return header
  }

  // A header that folds handles its own clicks; one that doesn't lets the click
  // put the cursor there.
  ignoreEvent(): boolean {
    return this.open !== undefined
  }
}

class BulletWidget extends WidgetType {
  constructor(readonly depth: number) {
    super()
  }

  eq(other: BulletWidget): boolean {
    return other.depth === this.depth
  }

  toDOM(): HTMLElement {
    const bullet = document.createElement('span')
    bullet.className = 'cm-bullet'
    bullet.textContent = ['•', '◦', '▪'][this.depth % 3]
    return bullet
  }

  ignoreEvent(): boolean {
    return false
  }
}

class RuleWidget extends WidgetType {
  eq(): boolean {
    return true
  }

  toDOM(): HTMLElement {
    const rule = document.createElement('span')
    rule.className = 'cm-rule'
    return rule
  }

  ignoreEvent(): boolean {
    return false
  }
}

// A table's cells, with their **bold**, *italic*, `code` and [link text] shown.
function cellHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (_, a, b) => `<strong>${a ?? b}</strong>`)
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
}

const cells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim())

// Where the text of cell `n` starts in a table's line (past its | and spaces).
function cellStart(line: string, n: number): number {
  let at = line.search(/\S/)
  if (line[at] === '|') at++
  for (let cell = 0; cell < n; cell++) {
    const pipe = line.slice(at).search(/(?<!\\)\|/)
    if (pipe < 0) break
    at += pipe + 1
  }
  while (line[at] === ' ') at++
  return Math.min(at, line.length)
}

class TableWidget extends WidgetType {
  constructor(readonly source: string) {
    super()
  }

  eq(other: TableWidget): boolean {
    return other.source === this.source
  }

  toDOM(view: EditorView): HTMLElement {
    const lines = this.source.split('\n')
    const rule = lines[1]
    const align = cells(rule ?? '').map((cell) =>
      /^:-+:$/.test(cell) ? 'center' : /-+:$/.test(cell) ? 'right' : 'left'
    )
    const wrap = document.createElement('div')
    wrap.className = 'cm-table'
    const table = document.createElement('table')
    // Each row knows which of the table's lines it is, so a click on a cell can put
    // the cursor in that cell's text.
    const row = (n: number, tag: 'th' | 'td'): HTMLTableRowElement => {
      const tr = document.createElement('tr')
      tr.dataset.line = String(n)
      cells(lines[n]).forEach((cell, i) => {
        const td = document.createElement(tag)
        td.style.textAlign = align[i] ?? 'left'
        td.dataset.cell = String(i)
        td.innerHTML = cellHtml(cell)
        tr.append(td)
      })
      return tr
    }
    const thead = document.createElement('thead')
    thead.append(row(0, 'th'))
    const tbody = document.createElement('tbody')
    for (let n = 2; n < lines.length; n++) if (lines[n].trim()) tbody.append(row(n, 'td'))
    table.append(thead, tbody)
    wrap.append(table)
    wrap.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      const cell = (event.target as HTMLElement).closest<HTMLElement>('[data-cell]')
      const n = Number(cell?.parentElement?.dataset.line ?? 0)
      const line = view.state.doc.lineAt(
        view.posAtDOM(wrap) + lines.slice(0, n).join('\n').length + (n ? 1 : 0)
      )
      view.dispatch({
        selection: { anchor: line.from + cellStart(line.text, Number(cell?.dataset.cell ?? 0)) }
      })
      view.focus()
    })
    return wrap
  }

  // A press on the table is handled above (into the cell clicked); the rest goes to
  // the editor.
  ignoreEvent(event: Event): boolean {
    return event.type === 'mousedown'
  }
}

const QUOTE_MARK = /^\s*>[ \t]?/
const CALLOUT_START = /^\s*>[ \t]?\[![A-Za-z-]+\][+-]?[ \t]*/
const DETAILS_OPEN = /^\s*<details(\s+open)?\s*>(.*)$/i
const SUMMARY = /<summary>(.*?)<\/summary>/i

function decorate(state: EditorState): DecorationSet {
  const { doc } = state
  const tree = syntaxTree(state)
  const found: Range<Decoration>[] = []
  const folds = state.field(flipped)
  const near = (from: number, to: number): boolean =>
    state.selection.ranges.some((range) => range.from <= to && range.to >= from)
  const onLine = (n: number): boolean => near(doc.line(n).from, doc.line(n).to)
  // Folded away, or drawn as something else: nothing else is drawn inside.
  const covered: [number, number][] = []
  const isCovered = (at: number): boolean => covered.some(([from, to]) => at > from && at < to)
  const inCode = (at: number): boolean => {
    for (let node = tree.resolveInner(at, 1); node.parent; node = node.parent) {
      if (node.name === 'FencedCode' || node.name === 'CodeBlock') return true
    }
    return false
  }
  const lineClass = (n: number, className: string): void => {
    found.push(Decoration.line({ class: className }).range(doc.line(n).from))
  }
  const hideQuoteMark = (n: number): void => {
    const line = doc.line(n)
    const mark = QUOTE_MARK.exec(line.text)
    if (mark && mark[0].length > 0 && !onLine(n)) {
      found.push(Decoration.replace({}).range(line.from, line.from + mark[0].length))
    }
  }

  // Toggles first: a closed one hides all that's in it.
  for (let n = 1; n <= doc.lines; n++) {
    const opening = DETAILS_OPEN.exec(doc.line(n).text)
    if (!opening || inCode(doc.line(n).from)) continue
    let summaryLine = n
    let summary = SUMMARY.exec(opening[2])
    if (!summary && n < doc.lines) {
      summary = SUMMARY.exec(doc.line(n + 1).text)
      if (summary) summaryLine = n + 1
    }
    let end = summaryLine + 1
    while (end <= doc.lines && doc.line(end).text.trim().toLowerCase() !== '</details>') end++
    if (end > doc.lines) continue
    const at = doc.line(n).from
    const open = !!opening[1] !== folds.has(at)
    const tags = onLine(n) || onLine(summaryLine) || onLine(end)
    const inside = near(at, doc.line(end).to)
    const title = summary?.[1].trim() || 'Details'
    if (!tags) {
      if (!open && !inside) {
        found.push(
          Decoration.replace({
            widget: new HeaderWidget('details', at, false, '', title, true),
            block: true
          }).range(at, doc.line(end).to)
        )
        covered.push([at, doc.line(end).to])
      } else {
        found.push(
          Decoration.replace({
            widget: new HeaderWidget('details', at, true, '', title, true),
            block: true
          }).range(at, doc.line(summaryLine).to)
        )
        found.push(Decoration.replace({ block: true }).range(doc.line(end).from, doc.line(end).to))
        covered.push([at, doc.line(summaryLine).to], [doc.line(end).from, doc.line(end).to])
        for (let body = summaryLine + 1; body < end; body++) lineClass(body, 'cm-details-body')
      }
    } else {
      for (let body = summaryLine + 1; body < end; body++) lineClass(body, 'cm-details-body')
    }
    n = end
  }

  tree.iterate({
    enter: (node) => {
      if (isCovered(node.from)) return false

      if (node.name === 'Blockquote') {
        // Only the outermost quote is drawn as one.
        for (let up = node.node.parent; up; up = up.parent) if (up.name === 'Blockquote') return
        const first = doc.lineAt(node.from).number
        const last = doc.lineAt(Math.max(node.from, node.to - 1)).number
        const head = calloutHead(doc.line(first).text.replace(QUOTE_MARK, ''))
        if (!head) {
          for (let n = first; n <= last; n++) {
            lineClass(
              n,
              ['cm-quote', n === first && 'first', n === last && 'last'].filter(Boolean).join(' ')
            )
            hideQuoteMark(n)
          }
          return
        }
        const { kind, icon, label, known } = calloutKind(head.type)
        const at = doc.line(first).from
        if (!known) {
          // A kind there isn't: underlined, saying what it'll look like.
          const name = at + doc.line(first).text.indexOf('[!') + 2
          found.push(
            Decoration.mark({
              class: 'cm-lint-unknown',
              attributes: {
                title: `There's no “${head.type}” kind of callout, so it shows as a note. Type over it to see the kinds there are.`
              }
            }).range(name, name + head.type.length)
          )
        }
        const folding = head.fold !== ''
        const open = folding ? (head.fold === '+') !== folds.has(at) : true
        const shown = open || near(at, doc.line(last).to)
        const end = shown ? last : first
        for (let n = first; n <= end; n++) {
          lineClass(
            n,
            [`cm-callout cm-callout-${kind}`, n === first && 'first', n === end && 'last']
              .filter(Boolean)
              .join(' ')
          )
          if (n > first) hideQuoteMark(n)
        }
        if (!onLine(first)) {
          const start = CALLOUT_START.exec(doc.line(first).text)?.[0].length ?? 0
          found.push(
            Decoration.replace({
              widget: new HeaderWidget(
                'callout',
                at,
                folding ? shown : undefined,
                icon,
                head.title ? '' : label,
                false
              )
            }).range(at, at + start)
          )
        }
        if (!shown && last > first) {
          // Folded: the rest of it goes, up to the end of its last line.
          found.push(Decoration.replace({}).range(doc.line(first).to, doc.line(last).to))
          covered.push([doc.line(first).to, doc.line(last).to])
        }
        return
      }

      if (node.name === 'FencedCode') {
        const first = doc.lineAt(node.from).number
        const last = doc.lineAt(node.to).number
        for (let n = first; n <= last; n++) {
          lineClass(
            n,
            ['cm-codeblock', n === first && 'first', n === last && 'last'].filter(Boolean).join(' ')
          )
        }
        // The ``` themselves, off the cursor's line; the language stays, faintly.
        for (const mark of node.node.getChildren('CodeMark')) {
          if (!onLine(doc.lineAt(mark.from).number)) {
            found.push(Decoration.replace({}).range(mark.from, mark.to))
          }
        }
        const info = node.node.getChild('CodeInfo')
        if (info) found.push(Decoration.mark({ class: 'cm-code-info' }).range(info.from, info.to))
        return false
      }

      if (node.name === 'HorizontalRule') {
        if (!onLine(doc.lineAt(node.from).number)) {
          found.push(Decoration.replace({ widget: new RuleWidget() }).range(node.from, node.to))
        }
        return false
      }

      if (node.name === 'ListMark') {
        const mark = state.sliceDoc(node.from, node.to)
        const line = doc.lineAt(node.from)
        if (!/^[-*+]$/.test(mark) || onLine(line.number)) return
        // A task's checkbox is enough on its own (tasks.ts draws it).
        if (/^\s*\[[ xX]\]/.test(state.sliceDoc(node.to, node.to + 5))) {
          found.push(Decoration.replace({}).range(node.from, node.to + 1))
          return
        }
        let depth = 0
        for (let up = node.node.parent; up; up = up.parent) if (up.name === 'BulletList') depth++
        found.push(
          Decoration.replace({ widget: new BulletWidget(Math.max(0, depth - 1)) }).range(
            node.from,
            node.to
          )
        )
        return
      }

      if (node.name === 'Table') {
        const first = doc.lineAt(node.from)
        const last = doc.lineAt(Math.max(node.from, node.to - 1))
        if (!near(first.from, last.to)) {
          found.push(
            Decoration.replace({
              widget: new TableWidget(doc.sliceString(first.from, last.to)),
              block: true
            }).range(first.from, last.to)
          )
        }
        return false
      }
      return undefined
    }
  })
  return Decoration.set(found, true)
}

const blockField = StateField.define<DecorationSet>({
  create: decorate,
  update(value, tr: Transaction) {
    if (
      tr.docChanged ||
      tr.effects.some((effect) => effect.is(toggleFold)) ||
      released([tr]) ||
      // Not mid-click (pointer.ts): a line opens out once it's let go.
      (!pressing(tr.state) &&
        (!!tr.selection || syntaxTree(tr.startState) !== syntaxTree(tr.state)))
    ) {
      return decorate(tr.state)
    }
    return value
  },
  provide: (field) => Prec.high(EditorView.decorations.from(field))
})

export const blocks: Extension = [flipped, blockField]
