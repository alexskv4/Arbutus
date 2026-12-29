import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { categoryColours, type Colour } from '../calendar/events'
import ColourSwatches from './ColourSwatches'

// The calendar's categories, and the colour of each: one picked here (written in
// the Calendar folder's Categories note), or one it gets by itself. Its events
// take it, unless an event has a colour of its own.

interface CategoriesDialogProps {
  // The categories the events are in.
  categories: string[]
  // Those given a colour, by name in lower case.
  chosen: ReadonlyMap<string, Colour>
  onChange: (category: string, colour: Colour | null) => void
  onClose: () => void
}

function CategoriesDialog(props: CategoriesDialogProps): React.JSX.Element {
  const { categories, chosen, onChange, onClose } = props

  // Escape closes it, wherever the focus is.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return createPortal(
    <div
      className="settings-backdrop"
      onPointerDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="task-editor categories-dialog" role="dialog" aria-label="Categories">
        <h2>Categories</h2>
        <p className="schedule-reading">
          Each category’s events are its colour, unless an event has one of its own.
        </p>
        {categories.length === 0 ? (
          <p className="calendar-nothing">
            No categories yet. Give an event one, and it shows up here.
          </p>
        ) : (
          <ul className="category-list">
            {categories.map((category) => {
              // The colour it'd get by itself, were none picked for it.
              const others = new Map(chosen)
              others.delete(category.toLowerCase())
              const automatic = categoryColours(categories, others)(category)
              return (
                <li key={category}>
                  <span className="category-name">{category}</span>
                  <ColourSwatches
                    value={chosen.get(category.toLowerCase()) ?? null}
                    onChange={(colour) => onChange(category, colour)}
                    auto={automatic}
                    autoLabel="Automatic"
                    label={`${category}’s colour`}
                  />
                </li>
              )
            })}
          </ul>
        )}
        <div className="greenhouse-planting-buttons">
          <button type="button" className="plant-submit" onClick={onClose} autoFocus>
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

export default CategoriesDialog
