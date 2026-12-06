// Runs the same screens in a plain browser (demo data only, nothing saved). Also used by vitest.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  root: 'src/renderer',
  plugins: [react()],
  server: { port: 5199, fs: { allow: ['../..'] } },
  build: { outDir: '../../dist-web', emptyOutDir: true }
})
