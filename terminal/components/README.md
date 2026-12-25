# @hmnk/components

[![npm version](https://img.shields.io/npm/v/@hmnk/components.svg)](https://www.npmjs.com/package/@hmnk/components)
[![license](https://img.shields.io/npm/l/@hmnk/components.svg)](https://www.npmjs.com/package/@hmnk/components)
[![downloads](https://img.shields.io/npm/dm/@hmnk/components.svg)](https://www.npmjs.com/package/@hmnk/components)

Vue 3 终端 prompt 组件：`<Select>`、`<MultiSelect>`、`<Confirm>`、`<Input>`、`<Autocomplete>`、`<Cascader>`、`<Rate>`、`<Slider>`。
统一取消语义：Ctrl+C / Esc 中断并抛出 `PromptCancelled`（可用 `isPromptCancelled` 判断，`reason` 为 `'ctrl-c' | 'esc'`）。

```bash
npm install @hmnk/components
```

```ts
import { promptConfirm, promptSelect, isPromptCancelled } from '@hmnk/components'

try {
  const color = await promptSelect('选择颜色', ['红', '蓝'], { bus, coordinator })
  const ok = await promptConfirm('确认删除？', { bus, coordinator, defaultValue: false })
} catch (err) {
  if (isPromptCancelled(err)) console.log('cancelled:', err.reason)
}
```
