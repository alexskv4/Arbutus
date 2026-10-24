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
