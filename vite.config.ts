import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

const r = (p: string): string => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  root: r('.'),
  plugins: [vue()],
  resolve: {
    alias: {
      // vue 包源码在 monorepo 里通过 vue/src 直接引用，裸 'vue' 需指到真实 npm 包
      vue: r('./vue/node_modules/vue/dist/vue.runtime.esm-bundler.js'),
      // 浏览器端运行需要 node 内置模块 stub（与 tsdown 构建的 alias 同一策略）
      'node:fs/promises': r('./vue/src/nodeFsStub.ts'),
      'node:path': r('./vue/src/nodeFsStub.ts'),
    },
  },
})
