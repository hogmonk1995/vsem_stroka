import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

const r = (p: string): string => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  base: '/vsem_stroka/',
  plugins: [vue()],
  resolve: {
    alias: {
      'node:fs/promises': r('./src/nodeFsStub.ts'),
      'node:path': r('./src/nodeFsStub.ts'),
    },
  },
  build: {
    outDir: 'dist-demo',
    emptyOutDir: true,
  },
})
