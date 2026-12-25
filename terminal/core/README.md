# @vsemstroka/core

VsemStroka 终端渲染运行时：双缓冲单元格 diff、ANSI 输出、统一键盘事件、最小布局引擎、Vue 3 custom renderer 与屏幕分区协调器。

```bash
npm install @vsemstroka/core
```

```ts
import { createTuiApp, Box, Text } from '@vsemstroka/core'
import { h } from '@vue/runtime-core'

const app = createTuiApp({
  root: () => h(Box, { border: 'round', padding: 1 }, {
    default: () => h(Text, { fg: '#00ff00' }, { default: () => 'Hello VsemStroka' }),
  }),
})
app.mount()
app.coordinator.appendText('输出区内容')
const owner = app.acquireLineOwner()
owner?.setLines(/* Cell[][] */)
```

测试渲染器（无需真实终端）：

```ts
import { renderToString } from '@vsemstroka/core'
renderToString(View, { columns: 40 })
```
