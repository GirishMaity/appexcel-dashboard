import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  server: {
    // Same-origin in dev, so the session cookie just works.
    proxy: { '/api': 'http://localhost:4000' },
  },
})
