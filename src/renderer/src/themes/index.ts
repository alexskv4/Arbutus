// The built-in themes. A theme is a CSS file of variable overrides scoped to
// [data-theme='<id>'] (see arborist.css); the default theme is the base tokens.
import './arborist.css'
import './sakura.css'
import './vector.css'
import type { ChimeId } from '../chimes'

export interface Theme {
  id: string
  name: string
  description: string
  // The focus timer's chime, unless Settings picks another.
  chime: ChimeId
}

export const THEMES: Theme[] = [
  {
    id: 'default',
    name: 'Default',
    description: 'Quiet greys. Dots and plain outlines.',
    chime: 'bell'
  },
  {
    id: 'arborist',
    name: 'Arborist',
    description: 'A forest garden: deep greens, woody browns, trees and fences.',
    chime: 'knock'
  },
  {
    id: 'sakura',
    name: 'Sakura',
    description:
      'A Japanese garden in blossom: soft pinks, plaster walls, torii and stepping stones.',
    chime: 'windbell'
  },
  {
    id: 'vector',
    name: 'Vector',
    description:
      'An arcade vector display: glowing lines of light on true black. Made for OLED screens.',
    chime: 'blip'
  }
]

// A theme's chime (the default theme's, for one that isn't known).
export const themeChime = (id: string | undefined): ChimeId =>
  (THEMES.find((theme) => theme.id === id) ?? THEMES[0]).chime

// Which theme is chosen is a viewing preference, so it lives in the app's own storage.
const THEME_KEY = 'theme'

export function savedTheme(): string {
  const id = localStorage.getItem(THEME_KEY)
  return THEMES.some((theme) => theme.id === id) ? id! : 'default'
}

export function applyTheme(id: string): void {
  document.documentElement.dataset.theme = id
  localStorage.setItem(THEME_KEY, id)
  // Once the new colours are in effect.
  requestAnimationFrame(colourWindowButtons)
}

// Whether the garden view draws stone paths and plot gates (in themes that have
// them). Also a viewing preference; on unless turned off.
const PATHS_KEY = 'paths'

export function savedPaths(): boolean {
  return localStorage.getItem(PATHS_KEY) !== 'off'
}

export function applyPaths(on: boolean): void {
  document.documentElement.dataset.paths = on ? 'on' : 'off'
  localStorage.setItem(PATHS_KEY, on ? 'on' : 'off')
}

// The window's own buttons sit on the top bar, so they take its colours: the
// page's background behind them, and the nav bar's text for their symbols.
function colourWindowButtons(): void {
  const background = getComputedStyle(document.body).backgroundColor
  const text = getComputedStyle(document.documentElement).getPropertyValue('--nav-text-current')
  window.api.setTitleBarColors(background, text.trim())
}
