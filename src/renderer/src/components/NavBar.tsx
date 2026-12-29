import type { TreeNode } from '../../../shared/types'
import { seedName } from '../files'
import FocusTimer from './FocusTimer'
import NavIcon from './NavIcon'
import PlantButton from './PlantButton'
import type { SettingsTab } from './Settings'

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
  // The calendar, the same way.
  inCalendar: boolean
  onCalendar: () => void
  // Opens Settings, at `tab` if given.
  onOpenSettings: (tab?: SettingsTab) => void
  // Opens a note (the focus log, from the focus timer).
  onOpenNote: (path: string) => void
  // Opens the welcome guide again.
  onHelp: () => void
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
  inCalendar,
  onCalendar,
  onOpenSettings,
  onOpenNote,
  onHelp,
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
        <NavIcon name="sidebar" />
      </button>
      <button className="nav-button" onClick={onBack} disabled={!onBack} title="Back (Alt+←)">
        <NavIcon name="back" />
      </button>
      <button
        className="nav-button"
        onClick={onForward}
        disabled={!onForward}
        title="Forward (Alt+→)"
      >
        <NavIcon name="forward" />
      </button>
      <button className="nav-button" onClick={() => onNavigate('')} title="Whole garden">
        <NavIcon name="garden" />
      </button>
      <button
        className="nav-button"
        onClick={() => onNavigate(parent)}
        disabled={parts.length === 0}
        title="Up one level"
      >
        <NavIcon name="up" />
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
        <FocusTimer onSettings={() => onOpenSettings('focus')} onOpenLog={onOpenNote} />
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
          <NavIcon name="greenhouse" />
        </button>
        <button
          className={inCalendar ? 'nav-button active' : 'nav-button'}
          onClick={onCalendar}
          aria-pressed={inCalendar}
          title={inCalendar ? 'Leave the calendar (back to where you were)' : 'Calendar'}
        >
          <NavIcon name="calendar" />
        </button>
        <button className="nav-button" onClick={onHelp} title="Help: how Arbutus works (F1)">
          <NavIcon name="help" />
        </button>
        <button className="nav-button" onClick={() => onOpenSettings()} title="Settings (Ctrl+,)">
          <NavIcon name="settings" />
        </button>
      </div>
    </nav>
  )
}

export default NavBar
