import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@vsemstroka/core': resolve(__dirname, 'terminal/core/src/index.ts'),
      '@vsemstroka/readline': resolve(__dirname, 'terminal/readline/src/index.ts'),
      '@vsemstroka/components': resolve(__dirname, 'terminal/components/src/index.ts'),
      'vsemstroka-vue': resolve(__dirname, 'vue/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['terminal/*/src/**/*.test.ts', 'vue/src/**/*.test.ts'],
  },
})
