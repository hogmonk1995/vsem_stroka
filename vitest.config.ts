import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@hmnk/core': resolve(__dirname, 'terminal/core/src/index.ts'),
      '@hmnk/readline': resolve(__dirname, 'terminal/readline/src/index.ts'),
      '@hmnk/components': resolve(__dirname, 'terminal/components/src/index.ts'),
      'vsemstroka-vue': resolve(__dirname, 'vue/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['terminal/*/src/**/*.test.ts', 'vue/src/**/*.test.ts'],
  },
})
