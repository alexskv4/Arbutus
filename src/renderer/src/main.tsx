// KaTeX's own look for typeset maths (and its fonts, bundled), then ours over it.
import 'katex/dist/katex.min.css'
import './assets/main.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { applyPaths, applyTheme, savedPaths, savedTheme } from './themes'
import { ThemeFilters } from './themes/ThemeFilters'
import { Tooltips } from './components/Tooltips'

// Before the first render, so the app never flashes in the wrong theme.
applyTheme(savedTheme())
applyPaths(savedPaths())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeFilters />
    <App />
    <Tooltips />
  </StrictMode>
)
