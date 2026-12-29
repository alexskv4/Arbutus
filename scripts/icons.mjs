// Makes the app's icon files from build/icon.svg: build/icon.png, icon.ico and
// icon.icns (for the installers), resources/icon.png (for the window), and the
// Microsoft Store package's tiles and logos in build/appx.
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

// The SVG drawn `logo` pixels across, centred on a clear `width` × `height` PNG:
// the Microsoft Store package's tiles and logos.
async function renderTile(win, width, height, logo) {
  const dataUrl = await win.webContents.executeJavaScript(`
    new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => {
        const canvas = document.createElement('canvas')
        canvas.width = ${width}
        canvas.height = ${height}
        const s = ${logo}
        canvas.getContext('2d').drawImage(image, (${width} - s) / 2, (${height} - s) / 2, s, s)
        resolve(canvas.toDataURL('image/png'))
      }
      image.onerror = () => reject(new Error('The icon SVG could not be drawn'))
      image.src = ${JSON.stringify('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg))}
    })`)
  return Buffer.from(dataUrl.split(',')[1], 'base64')
}

// The Store package's pictures (build/appx, picked up by electron-builder): each at
// 100%, 200% and 400% scale, and the taskbar/Start icon at exact sizes too, so
// Windows never has to blur one up. `logo` is how much of the tile the tree fills.
const TILES = [
  { name: 'StoreLogo', width: 50, height: 50, logo: 1 },
  { name: 'Square44x44Logo', width: 44, height: 44, logo: 1 },
  { name: 'SmallTile', width: 71, height: 71, logo: 0.7 },
  { name: 'Square150x150Logo', width: 150, height: 150, logo: 0.6 },
  { name: 'Wide310x150Logo', width: 310, height: 150, logo: 0.6 },
  { name: 'LargeTile', width: 310, height: 310, logo: 0.55 }
]
const SCALES = [100, 200, 400]
// The taskbar and Start icon at the sizes Windows asks for; "unplated" ones are
// shown with no coloured square behind them.
const TARGET_SIZES = [16, 24, 32, 48, 256]

async function writeAppxAssets(win) {
  const dir = path.join(root, 'build', 'appx')
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  for (const { name, width, height, logo } of TILES) {
    for (const scale of SCALES) {
      const w = Math.round((width * scale) / 100)
      const h = Math.round((height * scale) / 100)
      const png = await renderTile(win, w, h, Math.round(Math.min(w, h) * logo))
      fs.writeFileSync(path.join(dir, `${name}.scale-${scale}.png`), png)
    }
  }
  for (const size of TARGET_SIZES) {
    const png = await renderTile(win, size, size, size)
    fs.writeFileSync(path.join(dir, `Square44x44Logo.targetsize-${size}.png`), png)
    fs.writeFileSync(path.join(dir, `Square44x44Logo.targetsize-${size}_altform-unplated.png`), png)
  }
}

// The logos Partner Center asks for with the Store listing (docs/store/logos):
// square, clear, the tree filling most of it.
const STORE_LOGOS = [300, 150, 71]

async function writeStoreLogos(win) {
  const dir = path.join(root, 'docs', 'store', 'logos')
  fs.mkdirSync(dir, { recursive: true })
  for (const size of STORE_LOGOS) {
    const png = await renderTile(win, size, size, Math.round(size * 0.9))
    fs.writeFileSync(path.join(dir, `logo-${size}.png`), png)
  }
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
  await writeAppxAssets(win)
  await writeStoreLogos(win)
  console.log(
    'Icons written: build/icon.png, icon.ico, icon.icns, resources/icon.png and build/appx/'
  )
  app.quit()
})
