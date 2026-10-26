import { useEffect, useId } from 'react'

// "Are you sure?" before something hard to take back. Cancel has focus, so an
// accidental Enter is safe; Escape or a click outside cancels too.

interface ConfirmDialogProps {
  title: string
  message: React.ReactNode
  // What the button that goes ahead says ("Move to Recycle Bin").
  confirm: string
  onCancel: () => void
  onConfirm: () => void
}

function ConfirmDialog({
  title,
  message,
  confirm,
  onCancel,
  onConfirm
}: ConfirmDialogProps): React.JSX.Element {
  const id = useId()
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onCancel])

  return (
    <div
      className="settings-backdrop"
      onPointerDown={(event) => event.target === event.currentTarget && onCancel()}
    >
      <div
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-message`}
      >
        <h2 id={`${id}-title`}>{title}</h2>
        <p id={`${id}-message`}>{message}</p>
        <div className="dialog-buttons">
          <button className="dialog-button" onClick={onCancel} autoFocus>
            Cancel
          </button>
          <button className="dialog-button danger" onClick={onConfirm}>
            {confirm}
          </button>
        </div>
      </div>
    </div>
  )
}

export default ConfirmDialog
