import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // Relative base so the build works both at a domain root and under a
  // GitHub Pages project path (/<repo>/).
  base: './',
  plugins: [react()],
})
