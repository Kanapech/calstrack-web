import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { applyAccent } from './lib/accent'
import App from './App.tsx'

// The inline script in index.html already applied theme + accent before
// first paint; this re-asserts them for the (rare) case it was skipped.
applyAccent()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)