// A view onto something you can pan and zoom (boards, and the garden): content
// point (px, py) is drawn at (x + px * zoom, y + py * zoom) in its viewport.
export interface Camera {
  x: number
  y: number
  zoom: number
}

export const IDENTITY: Camera = { x: 0, y: 0, zoom: 1 }

// Zooms to exactly `zoom`, keeping the content under viewport point (px, py) where it is.
export function zoomAround(camera: Camera, zoom: number, px: number, py: number): Camera {
  const scale = zoom / camera.zoom
  return { x: px - (px - camera.x) * scale, y: py - (py - camera.y) * scale, zoom }
}

// How much a Ctrl + scroll zooms by. A trackpad pinch comes as many small steps,
// scaled so exp(-deltaY / 100) is how far the fingers spread, so it follows them
// exactly; a mouse wheel's notches (100 or so each) zoom a gentler 20% a notch.
const PINCH_STEP = 50
export function wheelZoom(deltaY: number): number {
  return Math.exp(-deltaY * (Math.abs(deltaY) < PINCH_STEP ? 0.01 : 0.002))
}
