import { resolve } from 'node:path'
import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
  // Bundle the workspace runtime layers so browser builds apply the fs stubs
  // without modifying the terminal packages.
  noExternal: [/@vsemstroka\//],
  external: [/^@vue\//, /^vue$/],
  alias: {
    'node:fs/promises': resolve(__dirname, 'src/nodeFsStub.ts'),
    'node:path': resolve(__dirname, 'src/nodeFsStub.ts'),
  },
})
