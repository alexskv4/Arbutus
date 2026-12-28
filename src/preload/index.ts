import { contextBridge, ipcRenderer } from 'electron'
import type { GardenApi } from '../shared/types'

// The only things the renderer can do. It never gets raw ipcRenderer or fs.
const api: GardenApi = {
  openGarden: () => ipcRenderer.invoke('garden:open'),
  restoreGarden: () => ipcRenderer.invoke('garden:restore'),
  listTree: () => ipcRenderer.invoke('garden:tree'),
  findTasks: () => ipcRenderer.invoke('garden:tasks'),
  readFile: (path) => ipcRenderer.invoke('garden:read', path),
  writeFile: (path, content) => ipcRenderer.invoke('garden:write', path, content),
  plant: (folder, kind, name) => ipcRenderer.invoke('garden:plant', folder, kind, name),
  attach: (folder, fileName, data) => ipcRenderer.invoke('garden:attach', folder, fileName, data),
  rename: (path, name) => ipcRenderer.invoke('garden:rename', path, name),
  move: (path, toFolder) => ipcRenderer.invoke('garden:move', path, toFolder),
  trash: (path) => ipcRenderer.invoke('garden:trash', path),
  tidyImages: (paths) => ipcRenderer.invoke('garden:tidy-images', paths),
  scheduleFocus: (at, message) => ipcRenderer.send('focus:schedule', at, message),
  onFocusDue: (listener) => {
    const handler = (): void => listener()
    ipcRenderer.on('focus:due', handler)
    return () => ipcRenderer.removeListener('focus:due', handler)
  },
  setTitleBarColors: (color, symbolColor) =>
    ipcRenderer.send('window:title-bar', color, symbolColor),
  licenses: () => ipcRenderer.invoke('app:licenses')
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.api = api
}
