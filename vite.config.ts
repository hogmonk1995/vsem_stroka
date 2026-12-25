import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

const r = (p: string): string => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  // GitHub Pages project site lives at /<repo>/.
  base: process.env.GITHUB_PAGES === '1' ? '/vsem_stroka/' : '/',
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
    rollupOptions: {
      // The demo page is the only HTML entry; tsdown owns the library build.
      input: r('./preview/index.html'),
    },
  },
  server: { port: 5178 },
})
