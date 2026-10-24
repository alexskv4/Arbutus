// The built-in themes. A theme is a CSS file of variable overrides scoped to
// [data-theme='<id>'] (see arborist.css); the default theme is the base tokens.
import './arborist.css'

export interface Theme {
  id: string
  name: string
  description: string
}

export const THEMES: Theme[] = [
  { id: 'default', name: 'Default', description: 'Quiet greys. Dots and plain outlines.' },
  {
    id: 'arborist',
    name: 'Arborist',
    description: 'A forest garden: deep greens, woody browns, trees and fences.'
  }
]

// Which theme is chosen is a viewing preference, so it lives in the app's own storage.
const THEME_KEY = 'theme'

export function savedTheme(): string {
  const id = localStorage.getItem(THEME_KEY)
  return THEMES.some((theme) => theme.id === id) ? id! : 'default'
}

export function applyTheme(id: string): void {
  document.documentElement.dataset.theme = id
  localStorage.setItem(THEME_KEY, id)
}
