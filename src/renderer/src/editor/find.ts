import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  replaceAll,
  replaceNext,
  search,
  SearchQuery,
  setSearchQuery
} from '@codemirror/search'
import { EditorSelection } from '@codemirror/state'
import { keymap, type EditorView, type Panel, type ViewUpdate } from '@codemirror/view'

// Find (Ctrl+F) and replace (Ctrl+H), in a note: a small bar floating at the top
// right of the editor in place of CodeMirror's own form. One box, with how many
// matches there are and which you're on; up and down; match case; and a replace
// row that opens when it's wanted. Typing finds as you go. Enter goes to the
// next, Shift+Enter the previous, Escape closes it. The matches themselves are
// highlighted by CodeMirror (.cm-searchMatch in main.css).

// Matches counted before it just says "1000+".
const COUNT_LIMIT = 1000

const ICONS = {
  up: '<path d="M4 10l4-4 4 4"/>',
  down: '<path d="M4 6l4 4 4-4"/>',
  close: '<path d="M4 4l8 8M12 4l-8 8"/>',
  replace: '<path d="M6 4l4 4-4 4"/>'
}

function icon(name: keyof typeof ICONS): string {
  return `<svg viewBox="0 0 16 16" aria-hidden="true">${ICONS[name]}</svg>`
}

function button(
  label: string,
  title: string,
  html: string,
  onClick: () => void
): HTMLButtonElement {
  const element = document.createElement('button')
  element.type = 'button'
  element.className = 'find-button'
  element.title = title
  element.setAttribute('aria-label', label)
  element.innerHTML = html
  // Keeps the cursor in the box (and the selection in the note) when pressed.
  element.addEventListener('mousedown', (event) => event.preventDefault())
  element.addEventListener('click', onClick)
  return element
}

function field(placeholder: string, label: string): HTMLInputElement {
  const input = document.createElement('input')
  input.className = 'find-field'
  input.placeholder = placeholder
  input.setAttribute('aria-label', label)
  input.spellcheck = false
  return input
}

class FindPanel implements Panel {
  dom: HTMLElement
  top = true
  private searchField: HTMLInputElement
  private replaceField: HTMLInputElement
  private count: HTMLElement
  private caseButton: HTMLButtonElement
  private replaceToggle: HTMLButtonElement
  private replaceRow: HTMLElement
  private query: SearchQuery
  // Where the cursor was when the bar opened: typing finds the first match from
  // there on.
  private start: number

  constructor(private view: EditorView) {
    this.query = getSearchQuery(view.state)
    this.start = view.state.selection.main.from

    this.searchField = field('Find', 'Find')
    // CodeMirror focuses (and selects) this when Ctrl+F is pressed again.
    this.searchField.setAttribute('main-field', 'true')
    this.searchField.value = this.query.search
    this.searchField.addEventListener('input', () => this.typed())
    this.searchField.addEventListener('keydown', (event) => this.keys(event, 'find'))

    this.replaceField = field('Replace with', 'Replace with')
    this.replaceField.value = this.query.replace
    this.replaceField.addEventListener('input', () =>
      this.changeQuery({ replace: this.replaceField.value })
    )
    this.replaceField.addEventListener('keydown', (event) => this.keys(event, 'replace'))

    this.count = document.createElement('span')
    this.count.className = 'find-count'
    this.count.setAttribute('aria-live', 'polite')

    this.caseButton = button('Match case', 'Match case', 'Aa', () =>
      this.changeQuery({ caseSensitive: !this.query.caseSensitive })
    )
    this.caseButton.classList.add('find-case')
    this.replaceToggle = button('Replace', 'Replace (Ctrl+H)', icon('replace'), () =>
      this.showReplace(this.replaceRow.hidden)
    )
    this.replaceToggle.classList.add('find-replace-toggle')

    const findRow = document.createElement('div')
    findRow.className = 'find-row'
    findRow.append(
      this.replaceToggle,
      this.searchField,
      this.count,
      this.caseButton,
      button('Previous match', 'Previous (Shift+Enter)', icon('up'), () => this.go(findPrevious)),
      button('Next match', 'Next (Enter)', icon('down'), () => this.go(findNext)),
      button('Close', 'Close (Escape)', icon('close'), () => this.close())
    )

    this.replaceRow = document.createElement('div')
    this.replaceRow.className = 'find-row'
    const replaceOne = button('Replace', 'Replace this one (Enter)', 'Replace', () =>
      this.go(replaceNext)
    )
    const replaceEvery = button('Replace all', 'Replace all (Ctrl+Alt+Enter)', 'All', () =>
      this.go(replaceAll)
    )
    replaceOne.classList.add('find-text-button')
    replaceEvery.classList.add('find-text-button')
    this.replaceRow.append(this.replaceField, replaceOne, replaceEvery)
    this.replaceRow.hidden = true

    this.dom = document.createElement('div')
    this.dom.className = 'garden-find'
    this.dom.setAttribute('role', 'search')
    this.dom.append(findRow, this.replaceRow)
    // The note's own keys don't reach in here, so these are handled here too.
    this.dom.addEventListener('keydown', (event) => {
      const mod = event.ctrlKey || event.metaKey
      if (event.key === 'Escape') {
        event.preventDefault()
        this.close()
      } else if (mod && event.key.toLowerCase() === 'h') {
        event.preventDefault()
        this.showReplace(true)
      } else if (mod && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        this.searchField.focus()
        this.searchField.select()
      }
    })
    this.refresh()
  }

  mount(): void {
    this.searchField.focus()
    this.searchField.select()
  }

  update(update: ViewUpdate): void {
    // Changed from outside (Ctrl+F with text selected): show it.
    for (const transaction of update.transactions) {
      for (const effect of transaction.effects) {
        if (effect.is(setSearchQuery) && !effect.value.eq(this.query)) {
          this.query = effect.value
          if (this.searchField.value !== this.query.search)
            this.searchField.value = this.query.search
          if (this.replaceField.value !== this.query.replace)
            this.replaceField.value = this.query.replace
        }
      }
    }
    if (
      update.docChanged ||
      update.selectionSet ||
      update.transactions.some((t) => t.effects.length)
    ) {
      this.refresh()
    }
  }

  // Ctrl+H, or the toggle: the replace row, and the cursor in it.
  showReplace(open: boolean): void {
    this.replaceRow.hidden = !open
    this.replaceToggle.classList.toggle('open', open)
    this.replaceToggle.setAttribute('aria-expanded', String(open))
    if (open) {
      this.replaceField.focus()
      this.replaceField.select()
    } else {
      this.searchField.focus()
    }
  }

  private changeQuery(change: Partial<ConstructorParameters<typeof SearchQuery>[0]>): void {
    const { search, caseSensitive, regexp, wholeWord, replace } = this.query
    this.query = new SearchQuery({ search, caseSensitive, regexp, wholeWord, replace, ...change })
    this.view.dispatch({ effects: setSearchQuery.of(this.query) })
  }

  // Finds as you type: the first match from where you were.
  private typed(): void {
    this.changeQuery({ search: this.searchField.value })
    if (!this.query.valid) return
    const { state } = this.view
    let first: { from: number; to: number } | null = null
    const after = this.query.getCursor(state, this.start)
    const next = after.next()
    if (!next.done) first = next.value
    else {
      const anywhere = this.query.getCursor(state).next()
      if (!anywhere.done) first = anywhere.value
    }
    if (first) {
      this.view.dispatch({
        selection: EditorSelection.single(first.from, first.to),
        scrollIntoView: true,
        userEvent: 'select.search'
      })
    }
  }

  private go(command: (view: EditorView) => boolean): void {
    command(this.view)
    this.start = this.view.state.selection.main.from
  }

  private keys(event: KeyboardEvent, row: 'find' | 'replace'): void {
    if (event.key !== 'Enter') return
    event.preventDefault()
    if (row === 'replace') this.go(event.ctrlKey && event.altKey ? replaceAll : replaceNext)
    else this.go(event.shiftKey ? findPrevious : findNext)
  }

  private close(): void {
    closeSearchPanel(this.view)
    this.view.focus()
  }

  // The count ("3 of 12"), and the buttons' states.
  private refresh(): void {
    this.caseButton.classList.toggle('on', this.query.caseSensitive)
    this.caseButton.setAttribute('aria-pressed', String(this.query.caseSensitive))
    if (!this.query.valid) {
      this.count.textContent = ''
      this.dom.classList.remove('none-found')
      return
    }
    const { main } = this.view.state.selection
    const cursor = this.query.getCursor(this.view.state)
    let total = 0
    let current = 0
    for (let next = cursor.next(); !next.done; next = cursor.next()) {
      total++
      if (next.value.from === main.from && next.value.to === main.to) current = total
      if (total >= COUNT_LIMIT) break
    }
    const many = total >= COUNT_LIMIT ? `${COUNT_LIMIT}+` : String(total)
    this.count.textContent = total === 0 ? 'No matches' : current ? `${current} of ${many}` : many
    this.dom.classList.toggle('none-found', total === 0)
  }
}

// Each bar, by its element, so Ctrl+H can find the one open.
const panels = new WeakMap<Element, FindPanel>()

export const find = [
  search({
    top: true,
    createPanel: (view) => {
      const panel = new FindPanel(view)
      panels.set(panel.dom, panel)
      return panel
    }
  }),
  keymap.of([
    {
      key: 'Mod-h',
      run: (view) => {
        openSearchPanel(view)
        const open = view.dom.querySelector('.garden-find')
        if (open) panels.get(open)?.showReplace(true)
        return true
      }
    }
  ])
]
