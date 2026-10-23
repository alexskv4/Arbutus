interface NavBarProps {
  // The open note or plot, relative to the garden root. '' is the whole garden.
  path: string
  onNavigate: (folder: string) => void
}

function NavBar({ path, onNavigate }: NavBarProps): React.JSX.Element {
  const parts = path ? path.split('/') : []
  const parent = parts.slice(0, -1).join('/')

  return (
    <nav className="navbar">
      <button className="nav-button" onClick={() => onNavigate('')} title="Back to garden">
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
          const label = part.replace(/\.md$/i, '')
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
    </nav>
  )
}

export default NavBar
