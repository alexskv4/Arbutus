import type { TreeNode } from '../../../shared/types'
import { seedName } from '../files'
import PlantButton from './PlantButton'

interface NavBarProps {
  // The open note or plot, relative to the garden root. '' is the whole garden.
  path: string
  onNavigate: (folder: string) => void
  sidebarOpen: boolean
  onToggleSidebar: () => void
  // Only offered in the garden view, where you can watch it grow.
  onPlant?: (kind: TreeNode['kind'], name: string) => Promise<() => void>
  // The greenhouse, where habits grow: whether you're in it, and the button that
  // goes there (or back out again).
  inGreenhouse: boolean
  onGreenhouse: () => void
  onOpenSettings: () => void
  // Back and Forward through where you've been; missing when there's nowhere to go.
  onBack?: () => void
  onForward?: () => void
}

function NavBar({
  path,
  onNavigate,
  sidebarOpen,
  onToggleSidebar,
  onPlant,
  inGreenhouse,
  onGreenhouse,
  onOpenSettings,
  onBack,
  onForward
}: NavBarProps): React.JSX.Element {
  const parts = path ? path.split('/') : []
  const parent = parts.slice(0, -1).join('/')

  return (
    <nav className="navbar">
      <button
        className="nav-button"
        onClick={onToggleSidebar}
        title={sidebarOpen ? 'Hide sidebar (Ctrl+B)' : 'Show sidebar (Ctrl+B)'}
        aria-pressed={sidebarOpen}
      >
        ☰
      </button>
      <button className="nav-button" onClick={onBack} disabled={!onBack} title="Back (Alt+←)">
        ‹
      </button>
      <button
        className="nav-button"
        onClick={onForward}
        disabled={!onForward}
        title="Forward (Alt+→)"
      >
        ›
      </button>
      <button className="nav-button" onClick={() => onNavigate('')} title="Whole garden">
        ⌂
      </button>
      <button
        className="nav-button"
        onClick={() => onNavigate(parent)}
        disabled={parts.length === 0}
        title="Up one level"
      >
        ↑
      </button>
      <ol className="crumbs">
        {parts.map((part, index) => {
          const crumbPath = parts.slice(0, index + 1).join('/')
          const label = seedName(part)
          return (
            <li key={crumbPath}>
              {index === parts.length - 1 ? (
                <span className="crumb current">{label}</span>
              ) : (
                <button className="crumb" onClick={() => onNavigate(crumbPath)}>
                  {label}
                </button>
              )}
            </li>
          )
        })}
      </ol>
      <div className="nav-end">
        {onPlant && <PlantButton onPlant={onPlant} />}
        <button
          className={inGreenhouse ? 'nav-button active' : 'nav-button'}
          onClick={onGreenhouse}
          aria-pressed={inGreenhouse}
          title={
            inGreenhouse
              ? 'Leave the greenhouse (back to where you were)'
              : "Greenhouse: habits and what's due today"
          }
        >
          {/* A little glasshouse. */}
          <svg className="nav-icon" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M2 14V7L8 2.5L14 7V14Z" />
            <path d="M8 2.5V14M2 9.5H14M5 5V14M11 5V14" />
          </svg>
        </button>
        <button className="nav-button" onClick={onOpenSettings} title="Settings (Ctrl+,)">
          ⚙
        </button>
      </div>
    </nav>
  )
}

export default NavBar
