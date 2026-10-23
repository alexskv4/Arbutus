import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { TreeNode } from '../../../shared/types'

interface PlantButtonProps {
  // Plants it, then resolves to a function that shows it in the garden.
  onPlant: (kind: TreeNode['kind'], name: string) => Promise<() => void>
}

// The + in the nav bar: plant a seed (note) or a new plot (folder) where you are.
function PlantButton({ onPlant }: PlantButtonProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<TreeNode['kind']>('note')
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)

  const root = useRef<HTMLDivElement>(null)

  const close = (): void => {
    setOpen(false)
    setName('')
    setError(null)
  }

  // Close on a click anywhere else. (Not on blur: switching windows would close it.)
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent): void => {
      if (!root.current?.contains(event.target as Node)) close()
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    try {
      const show = await onPlant(kind, name)
      // Close first, so the panel is gone before the garden starts re-tiling.
      flushSync(close)
      show()
    } catch (caught) {
      // Errors from the main process arrive wrapped in Electron's IPC prefix.
      const message = caught instanceof Error ? caught.message : String(caught)
      setError(message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    }
  }

  return (
    <div className="plant" ref={root}>
      <button
        className="nav-button"
        onClick={() => (open ? close() : setOpen(true))}
        title="Plant something"
        aria-expanded={open}
      >
        +
      </button>
      {open && (
        <form
          className="plant-panel"
          onSubmit={submit}
          onKeyDown={(event) => event.key === 'Escape' && close()}
        >
          <div className="plant-kinds" role="radiogroup" aria-label="What to plant">
            {(['note', 'folder'] as const).map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={kind === option}
                className={kind === option ? 'plant-kind selected' : 'plant-kind'}
                onClick={() => setKind(option)}
              >
                {option === 'note' ? 'Seed' : 'Plot'}
              </button>
            ))}
          </div>
          <input
            className="plant-name"
            value={name}
            onChange={(event) => {
              setName(event.target.value)
              setError(null)
            }}
            placeholder={kind === 'note' ? 'Name your seed' : 'Name your plot'}
            aria-label="Name"
            autoFocus
          />
          {error && <p className="plant-error">{error}</p>}
          <button type="submit" className="plant-submit" disabled={!name.trim()}>
            Plant
          </button>
        </form>
      )}
    </div>
  )
}

export default PlantButton
