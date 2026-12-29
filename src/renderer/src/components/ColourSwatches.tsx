import { COLOURS, colourVar, type Colour } from '../calendar/events'

// Picking a colour for an event or a category: a swatch for the one it'd have by
// itself (its category's, or one picked for it), then the theme's eight. Round,
// and big enough to tap.

interface ColourSwatchesProps {
  // The colour picked, or null for the one it'd have by itself.
  value: Colour | null
  onChange: (colour: Colour | null) => void
  // The colour it'd have by itself (CSS), and what to call that.
  auto: string
  autoLabel: string
  label: string
}

function ColourSwatches(props: ColourSwatchesProps): React.JSX.Element {
  const { value, onChange, auto, autoLabel, label } = props
  return (
    <span className="colour-swatches" role="radiogroup" aria-label={label}>
      <button
        type="button"
        role="radio"
        aria-checked={value === null}
        className={value === null ? 'colour-swatch auto chosen' : 'colour-swatch auto'}
        style={{ '--swatch': auto } as React.CSSProperties}
        onClick={() => onChange(null)}
        title={autoLabel}
      >
        <span className="colour-swatch-dot" aria-hidden="true" />
        {autoLabel}
      </button>
      {COLOURS.map((colour) => (
        <button
          key={colour}
          type="button"
          role="radio"
          aria-checked={value === colour}
          aria-label={colour}
          className={value === colour ? 'colour-swatch chosen' : 'colour-swatch'}
          style={{ '--swatch': colourVar(colour) } as React.CSSProperties}
          onClick={() => onChange(colour)}
          title={colour[0].toUpperCase() + colour.slice(1)}
        >
          <span className="colour-swatch-dot" aria-hidden="true" />
        </button>
      ))}
    </span>
  )
}

export default ColourSwatches
