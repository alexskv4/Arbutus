// The tools for lining up, sizing and tidying several selected cards on a board
// (BoardEditor).
import { Fragment } from 'react'

export type Arrangement =
  | 'left'
  | 'centre'
  | 'right'
  | 'top'
  | 'middle'
  | 'bottom'
  | 'across'
  | 'down'
  | 'width'
  | 'height'
  | 'tidy'

// Each tool's icon: a line for the edge or centre things meet at, and bars for
// the cards. Drawn on a 16×16 grid in the text colour.
const TOOLS: { how: Arrangement; title: string; icon: React.JSX.Element }[] = [
  {
    how: 'left',
    title: 'Align left edges',
    icon: (
      <>
        <line x1="2" y1="1" x2="2" y2="15" />
        <rect x="4" y="3" width="9" height="3" />
        <rect x="4" y="10" width="6" height="3" />
      </>
    )
  },
  {
    how: 'centre',
    title: 'Align centres, across',
    icon: (
      <>
        <line x1="8" y1="1" x2="8" y2="15" />
        <rect x="3" y="3" width="10" height="3" />
        <rect x="5" y="10" width="6" height="3" />
      </>
    )
  },
  {
    how: 'right',
    title: 'Align right edges',
    icon: (
      <>
        <line x1="14" y1="1" x2="14" y2="15" />
        <rect x="3" y="3" width="9" height="3" />
        <rect x="6" y="10" width="6" height="3" />
      </>
    )
  },
  {
    how: 'top',
    title: 'Align top edges',
    icon: (
      <>
        <line x1="1" y1="2" x2="15" y2="2" />
        <rect x="3" y="4" width="3" height="9" />
        <rect x="10" y="4" width="3" height="6" />
      </>
    )
  },
  {
    how: 'middle',
    title: 'Align middles, down',
    icon: (
      <>
        <line x1="1" y1="8" x2="15" y2="8" />
        <rect x="3" y="3" width="3" height="10" />
        <rect x="10" y="5" width="3" height="6" />
      </>
    )
  },
  {
    how: 'bottom',
    title: 'Align bottom edges',
    icon: (
      <>
        <line x1="1" y1="14" x2="15" y2="14" />
        <rect x="3" y="3" width="3" height="9" />
        <rect x="10" y="6" width="3" height="6" />
      </>
    )
  },
  {
    how: 'across',
    title: 'Space evenly across (three or more)',
    icon: (
      <>
        <rect x="1.5" y="4" width="2.5" height="8" />
        <rect x="6.75" y="4" width="2.5" height="8" />
        <rect x="12" y="4" width="2.5" height="8" />
      </>
    )
  },
  {
    how: 'down',
    title: 'Space evenly down (three or more)',
    icon: (
      <>
        <rect x="4" y="1.5" width="8" height="2.5" />
        <rect x="4" y="6.75" width="8" height="2.5" />
        <rect x="4" y="12" width="8" height="2.5" />
      </>
    )
  },
  {
    how: 'width',
    title: 'Match widths (to the widest)',
    icon: (
      <>
        <line x1="1.5" y1="2" x2="1.5" y2="14" />
        <line x1="14.5" y1="2" x2="14.5" y2="14" />
        <rect x="3.5" y="3.5" width="9" height="3" />
        <rect x="3.5" y="9.5" width="9" height="3" />
      </>
    )
  },
  {
    how: 'height',
    title: 'Match heights (to the tallest)',
    icon: (
      <>
        <line x1="2" y1="1.5" x2="14" y2="1.5" />
        <line x1="2" y1="14.5" x2="14" y2="14.5" />
        <rect x="3.5" y="3.5" width="3" height="9" />
        <rect x="9.5" y="3.5" width="3" height="9" />
      </>
    )
  },
  {
    how: 'tidy',
    title: 'Tidy into a grid',
    icon: (
      <>
        <rect x="2" y="2" width="5" height="5" />
        <rect x="9" y="2" width="5" height="5" />
        <rect x="2" y="9" width="5" height="5" />
        <rect x="9" y="9" width="5" height="5" />
      </>
    )
  }
]

// Where a divider goes: before aligning down, spacing out, sizes, and tidying.
const SECTION_STARTS: Arrangement[] = ['top', 'across', 'width', 'tidy']

interface ArrangeBarProps {
  // How many things would be arranged (a group and its cards count as one).
  count: number
  onArrange: (how: Arrangement) => void
}

function ArrangeBar({ count, onArrange }: ArrangeBarProps): React.JSX.Element {
  return (
    <>
      {TOOLS.map(({ how, title, icon }) => (
        <Fragment key={how}>
          {SECTION_STARTS.includes(how) && <span className="board-toolbar-divider" />}
          <button
            className="nav-button"
            onClick={() => onArrange(how)}
            disabled={(how === 'across' || how === 'down') && count < 3}
            title={title}
            aria-label={title}
          >
            <svg className="board-arrange-icon" viewBox="0 0 16 16" aria-hidden="true">
              {icon}
            </svg>
          </button>
        </Fragment>
      ))}
    </>
  )
}

export default ArrangeBar
