// Small copies of big images, for drawing them small: a 4000px photo shown 200px
// wide on a board costs nearly as much as showing it full size. Each is made once
// per session, kept in memory only; nothing is written to the garden.

// How wide a copy is, in real screen pixels (on a 175% display, a card 320 wide
// at 100% zoom is 560). Drawn wider than this, the full image is used.
export const THUMBNAIL_WIDTH = 1024

const made = new Map<string, Promise<string>>()

// A URL for a small copy of the image at `url`, or `url` itself when it's small
// already or can't be shrunk (SVG, say).
export function thumbnail(url: string): Promise<string> {
  let copy = made.get(url)
  if (!copy) {
    copy = shrink(url).catch(() => url)
    made.set(url, copy)
  }
  return copy
}

async function shrink(url: string): Promise<string> {
  // Decoded off the page's thread, so even a huge image doesn't stall the board.
  const bitmap = await createImageBitmap(await (await fetch(url)).blob())
  try {
    if (bitmap.width <= THUMBNAIL_WIDTH) return url
    const height = Math.max(1, Math.round((bitmap.height * THUMBNAIL_WIDTH) / bitmap.width))
    const canvas = new OffscreenCanvas(THUMBNAIL_WIDTH, height)
    const context = canvas.getContext('2d')!
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, THUMBNAIL_WIDTH, height)
    // WebP keeps transparency, unlike JPEG.
    return URL.createObjectURL(await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 }))
  } finally {
    bitmap.close()
  }
}
