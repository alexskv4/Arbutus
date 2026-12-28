import { app, shell, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import { readFile } from 'fs/promises'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { registerFocusHandlers } from './focus'
import { registerGardenHandlers, registerGardenScheme } from './garden'

// The app was called Garden before Arbutus, and Electron names the settings folder
// (userData: settings.json, the page's localStorage) after the app. Keep using the
// old folder so nothing set before the rename is lost. A folder given on purpose
// (app.setPath before this runs) is left alone.
if (app.getPath('userData') === join(app.getPath('appData'), app.getName())) {
  app.setPath('userData', join(app.getPath('appData'), 'garden'))
}

registerGardenScheme()

// The app draws its own top bar (the nav bar), in the theme's colours. On Windows
// and Linux the window's own buttons sit over its right-hand end, coloured to
// match by the page (window:title-bar). macOS keeps its usual title bar.
const OWN_TITLE_BAR = process.platform !== 'darwin'
// The nav bar's height, without its bottom border.
const TITLE_BAR_HEIGHT = 44

function createWindow(): void {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform !== 'darwin' ? { icon } : {}),
    ...(OWN_TITLE_BAR
      ? {
          titleBarStyle: 'hidden',
          titleBarOverlay: { color: '#1b1b1f', symbolColor: '#e8e3cf', height: TITLE_BAR_HEIGHT }
        }
      : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  // In development electron-toolkit makes the app's ID electron.exe's own path (so
  // notifications work without an installed shortcut), and Windows then gives the
  // taskbar button electron.exe's icon. Give the window its own ID and the app's
  // icon instead; notifications keep the app's ID. (Installed, the app's ID already
  // matches its shortcut, which has the right icon.)
  if (is.dev && process.platform === 'win32') {
    mainWindow.setAppDetails({
      appId: 'app.arbutus.dev',
      appIconPath: join(__dirname, '../../build/icon.ico'),
      relaunchDisplayName: 'Arbutus'
    })
  }

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  // New windows (like a link opened from a note) go to the default browser instead,
  // but only for web and mail links: never file:// or other apps' URL schemes.
  mainWindow.webContents.setWindowOpenHandler((details) => {
    if (/^(https?:|mailto:)/i.test(details.url)) shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  // Set app user model id for windows
  // Installed from the Microsoft Store, the package gives the app its ID (and its
  // notifications and taskbar button go by it): setting another would break those.
  if (!process.windowsStore) electronApp.setAppUserModelId('app.arbutus')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  registerGardenHandlers()
  registerFocusHandlers()

  // Settings > About: Arbutus's own licence (LICENSE, packed with the app) and the
  // notices of the open-source software in it (written by the build:
  // electron.vite.config.ts). Null for either that isn't there (as in development).
  ipcMain.handle('app:licenses', async () => {
    const read = (path: string): Promise<string | null> => readFile(path, 'utf8').catch(() => null)
    return {
      license: await read(join(app.getAppPath(), 'LICENSE')),
      notices: await read(join(__dirname, '../renderer/third-party-notices.txt'))
    }
  })

  // The page tells us its theme's colours for the window's buttons.
  ipcMain.on('window:title-bar', (event, color: unknown, symbolColor: unknown) => {
    if (!OWN_TITLE_BAR || typeof color !== 'string' || typeof symbolColor !== 'string') return
    BrowserWindow.fromWebContents(event.sender)?.setTitleBarOverlay({ color, symbolColor })
  })

  createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
