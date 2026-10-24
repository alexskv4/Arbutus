// Makes the app's icon files from build/icon.svg: build/icon.png, icon.ico and
// icon.icns (for the installers) and resources/icon.png (for the window).
// Run with `npm run icons`. It uses Electron itself to draw the SVG, so it needs
// nothing else installed.
import { app, BrowserWindow } from 'electron'
import fs from 'fs'
import path from 'path'

const root = path.join(import.meta.dirname, '..')
const svg = fs.readFileSync(path.join(root, 'build', 'icon.svg'), 'utf8')

// The SVG drawn as a square PNG `size` pixels across.
async function render(win, size) {
  const dataUrl = await win.webContents.executeJavaScript(`
    new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = ${size}
        canvas.getContext('2d').drawImage(image, 0, 0, ${size}, ${size})
        resolve(canvas.toDataURL('image/png'))
      }
      image.onerror = () => reject(new Error('The icon SVG could not be drawn'))
      image.src = ${JSON.stringify('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg))}
    })`)
  return Buffer.from(dataUrl.split(',')[1], 'base64')
}

// Windows .ico: a directory of images, each stored as a PNG.
function ico(pngs) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(1, 2) // an icon
  header.writeUInt16LE(pngs.length, 4)
  const entries = []
  let offset = 6 + 16 * pngs.length
  for (const { size, png } of pngs) {
    const entry = Buffer.alloc(16)
    entry.writeUInt8(size >= 256 ? 0 : size, 0) // 0 means 256
    entry.writeUInt8(size >= 256 ? 0 : size, 1)
    entry.writeUInt16LE(1, 4) // colour planes
    entry.writeUInt16LE(32, 6) // bits per pixel
    entry.writeUInt32LE(png.length, 8)
    entry.writeUInt32LE(offset, 12)
    entries.push(entry)
    offset += png.length
  }
  return Buffer.concat([header, ...entries, ...pngs.map(({ png }) => png)])
}

// macOS .icns: tagged chunks, each a PNG.
function icns(chunks) {
  const parts = chunks.map(({ type, png }) => {
    const head = Buffer.alloc(8)
    head.write(type, 0, 'ascii')
    head.writeUInt32BE(png.length + 8, 4)
    return Buffer.concat([head, png])
  })
  const head = Buffer.alloc(8)
  head.write('icns', 0, 'ascii')
  head.writeUInt32BE(8 + parts.reduce((sum, part) => sum + part.length, 0), 4)
  return Buffer.concat([head, ...parts])
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false })
  await win.loadURL('about:blank')
  const png = {}
  for (const size of [16, 24, 32, 48, 64, 128, 256, 512, 1024]) png[size] = await render(win, size)

  fs.writeFileSync(path.join(root, 'build', 'icon.png'), png[512])
  fs.writeFileSync(path.join(root, 'resources', 'icon.png'), png[512])
  fs.writeFileSync(
    path.join(root, 'build', 'icon.ico'),
    ico([16, 24, 32, 48, 64, 128, 256].map((size) => ({ size, png: png[size] })))
  )
  fs.writeFileSync(
    path.join(root, 'build', 'icon.icns'),
    icns([
      { type: 'icp4', png: png[16] },
      { type: 'icp5', png: png[32] },
      { type: 'icp6', png: png[64] },
      { type: 'ic07', png: png[128] },
      { type: 'ic08', png: png[256] },
      { type: 'ic09', png: png[512] },
      { type: 'ic10', png: png[1024] }
    ])
  )
  console.log('Icons written: build/icon.png, icon.ico, icon.icns and resources/icon.png')
  app.quit()
})
