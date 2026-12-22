/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
const abs = (f: string) => new URL(f, import.meta.url).pathname

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: { main: abs('./index.html'), preview: abs('./preview.html') },
    },
  },
  test: { include: ['src/**/*.test.ts'], environment: 'node', testTimeout: 60000 },
})
