import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'
import { resolve } from 'node:path'

const api = `http://127.0.0.1:${process.env.FAMILY_PORT ?? 1969}`

export default defineConfig({
  root: 'web',
  plugins: [preact()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    target: 'es2023',
    assetsInlineLimit: 0,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'web/index.html'),
        flight: resolve(import.meta.dirname, 'web/flight.html'),
        projector: resolve(import.meta.dirname, 'web/projector.html'),
      },
    },
  },
  server: { host: '127.0.0.1', port: 5199, proxy: { '/lib': api, '/original': api, '/api': api } },
})
