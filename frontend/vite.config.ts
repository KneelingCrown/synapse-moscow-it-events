import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  server: {
    host: '127.0.0.1',
    proxy: {
      '/api': { target: process.env.SYNAPSE_API || 'http://127.0.0.1:8000', changeOrigin: false },
    },
  },
  plugins: [react()],
})
