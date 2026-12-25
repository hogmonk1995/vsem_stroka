# @vsemstroka/readline

命令式行编辑器：纯函数编辑核心 + 历史（JSONL 落盘、去重、上限）+ 补全源注册/Tab 循环/双 Tab 展开 + fish 式 ghost 建议。

```bash
npm install @vsemstroka/readline
```

```ts
import { EventBus, ScreenCoordinator } from '@vsemstroka/core'
import { ReadlineSession, CompletionRegistry, createCommandSource, createHotwordSource, History } from '@vsemstroka/readline'

const bus = new EventBus()
const coordinator = new ScreenCoordinator({ columns: 80, rows: 24 })
const completion = new CompletionRegistry()
completion.register(createCommandSource(['add', 'done', 'list']))
completion.register(createHotwordSource('hotwords', ['购物', '工作'], 100))
const history = new History({ file: '.vsemstroka-history.jsonl', limit: 500 })
await history.load()

const session = new ReadlineSession(coordinator, bus, { history, completion, prompt: '❯ ' })
const line = await session.readline()
```
