import { BrowserWindow, ipcMain, Notification } from 'electron'

// The focus timer's end (renderer: focus.ts) is kept here, not in the page: a page's
// own timers are slowed right down while its window is hidden or covered, which
// could make a session end a minute late. When it's due, the page hears (and
// chimes); if Arbutus isn't the window you're using, Windows says so too.

let due: ReturnType<typeof setTimeout> | null = null

export function registerFocusHandlers(): void {
  // `at` (ms since 1970) is when the session running ends, or null if none is.
  // `message` is what to say then.
  ipcMain.on('focus:schedule', (event, at: unknown, message: unknown) => {
    if (due) clearTimeout(due)
    due = null
    if (typeof at !== 'number' || !Number.isFinite(at)) return
    const { title, body } = (message ?? {}) as { title?: unknown; body?: unknown }
    const sender = event.sender
    due = setTimeout(
      () => {
        due = null
        if (sender.isDestroyed()) return
        sender.send('focus:due')
        const window = BrowserWindow.fromWebContents(sender)
        if (!window || window.isFocused()) return
        if (Notification.isSupported() && typeof title === 'string') {
          // Silent: the page plays its own chime.
          const notice = new Notification({
            title,
            body: typeof body === 'string' ? body : '',
            silent: true
          })
          notice.on('click', () => {
            if (window.isDestroyed()) return
            if (window.isMinimized()) window.restore()
            window.focus()
          })
          notice.show()
        }
        // The taskbar button flashes until you come back to it.
        window.flashFrame(true)
        window.once('focus', () => window.flashFrame(false))
      },
      Math.max(0, at - Date.now())
    )
  })
}
