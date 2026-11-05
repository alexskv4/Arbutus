import { useEffect } from 'react'
import { THEMES } from '../themes'

interface SettingsProps {
  theme: string
  onTheme: (id: string) => void
  // Stone paths and gates in the garden view.
  paths: boolean
  onPaths: (on: boolean) => void
  onClose: () => void
}

// The settings window. One tab for now: Themes.
function Settings({ theme, onTheme, paths, onPaths, onClose }: SettingsProps): React.JSX.Element {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div
      className="settings-backdrop"
      onPointerDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="settings" role="dialog" aria-modal="true" aria-label="Settings">
        <nav className="settings-tabs">
          <h1 className="settings-title">Settings</h1>
          <button className="settings-tab active" aria-current="page">
            Themes
          </button>
        </nav>
        <section className="settings-body">
          <button className="settings-close nav-button" onClick={onClose} title="Close (Esc)">
            ×
          </button>
          <h2>Themes</h2>
          <p className="settings-hint">How your garden looks. Applies straight away.</p>
          <div className="theme-grid">
            {THEMES.map((option) => (
              <button
                key={option.id}
                className={option.id === theme ? 'theme-card selected' : 'theme-card'}
                aria-pressed={option.id === theme}
                onClick={() => onTheme(option.id)}
              >
                <ThemePreview id={option.id} />
                <span className="theme-name">{option.name}</span>
                <span className="theme-description">{option.description}</span>
              </button>
            ))}
          </div>

          <label className="settings-switch-row">
            <span>
              <span className="settings-switch-name">Stone paths and gates</span>
              <span className="settings-switch-description">
                Stepping-stone paths between plots, and a gate on each, in themes that draw them
                (Arborist).
              </span>
            </span>
            <button
              className="settings-switch"
              role="switch"
              aria-checked={paths}
              onClick={() => onPaths(!paths)}
            />
          </label>
        </section>
      </div>
    </div>
  )
}

// A tiny garden drawn with the theme's own styles: data-theme scopes its variables.
function ThemePreview({ id }: { id: string }): React.JSX.Element {
  return (
    <span className="theme-preview" data-theme={id} aria-hidden="true">
      <span className="plot">
        <span className="plot-name">woodworking</span>
        <span className="seeds" style={{ '--seed-columns': 3 } as React.CSSProperties}>
          {[0, 1, 2, 3, 1].map((variant, index) => (
            <span
              key={index}
              className="seed"
              data-variant={variant}
              data-growth={[3, 1, 2, 0, 2][index]}
            />
          ))}
          <span className="seed board-seed" data-growth={2} />
        </span>
      </span>
      <span className="plot">
        <span className="plot-name">synths</span>
        <span className="seeds" style={{ '--seed-columns': 2 } as React.CSSProperties}>
          {[2, 3, 0].map((variant, index) => (
            <span
              key={index}
              className="seed"
              data-variant={variant}
              data-growth={[1, 3, 2][index]}
            />
          ))}
          <span className="seed ink-seed" data-variant={0} data-growth={3} />
        </span>
      </span>
    </span>
  )
}

export default Settings
