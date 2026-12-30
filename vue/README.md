# vsemstroka-vue

[![npm version](https://img.shields.io/npm/v/vsemstroka-vue.svg)](https://www.npmjs.com/package/vsemstroka-vue)
[![license](https://img.shields.io/npm/l/vsemstroka-vue.svg)](https://www.npmjs.com/package/vsemstroka-vue)
[![downloads](https://img.shields.io/npm/dm/vsemstroka-vue.svg)](https://www.npmjs.com/package/vsemstroka-vue)

Vue 3 浏览器端命令行 UI 插件——在你的网页里嵌入一个功能完整的终端：行编辑、Tab 补全、ghost 提词、命令历史、以及 Element-Plus 风格的 prompt 组件（select / confirm / input / password / cascader / rate / slider）。支持中文 IME 输入，内置 websocket 友好的双工事件通道。

```bash
npm install vsemstroka-vue
```

```ts
import { createApp } from 'vue'
import App from './App.vue'
import { VsemStrokaPlugin } from 'vsemstroka-vue'

createApp(App).use(VsemStrokaPlugin).mount('#app')
```

```vue
<template>
  <VsemStrokaTerminal @command="onCommand" />
</template>
```

## 演示

![vsemstroka-vue 演示](./demo.gif)

在线 Demo：<https://hogmonk1995.github.io/vsem_stroka/>

## 为什么是 vsemstroka-vue

一句话定位：**浏览器里的 async/await 命令行框架**——不是终端模拟器，也不是回调式的命令分发器。命令处理、prompt 交互流程、输出渲染、历史持久化全部在前端闭环，接上就能用。

与同类项目的关键区别：

- **vs xterm.js**：xterm.js 是终端*模拟器*（VS Code 集成终端的渲染层），官方文档明确指出它"NOT a shell"，必须连接 node-pty / WebSocket 后端才能工作，你不能在里面直接写一个网页命令行应用。vsemstroka-vue 解决的是它完全不覆盖的另一层问题：命令注册分发、交互式 prompt 流、输出渲染与历史管理。如果你的场景恰恰是"把一条条命令和交互式问答跑在浏览器里"，用 xterm.js 意味着你要自己造这一整层——而这正是本包的全部。
- **vs vue-web-terminal**：命令执行是 `exec-cmd` 回调风格（success/failed 回调），多步交互流程要靠回调嵌套手写状态机。vsemstroka-vue 的 prompt 是原生 `await api.confirm(...)` / `await api.cascader(...)`，多层向导就是一段顺序 async 函数。
- **vs vue-command**：命令即组件的思路不错，但没有 prompt 组件族——select/confirm 都要自己用 DOM 实现。本包内置 8 个 Element-Plus 风格 prompt（含 cascader / rate / slider，同类项目均无），且全部走统一的终端渲染管线。
- **vs jQuery Terminal**：依赖 jQuery、生态是 JSON-RPC 后端模式；本包零 jQuery、TypeScript 原生、Vue 组件直接嵌入输出区。
- **vs inquirer.js**：inquirer.js 是 Node-only 的——在浏览器里打包会直接失败。它定义的 async/await prompt 体验正是本包在浏览器端复刻并补全的对象（外加中文 IME 与组件渲染）。

社区实践佐证：YuIndex 的作者公开写过弃用 xterm.js 自研命令行界面的理由——"中文社区资料较少，中文字符兼容问题排查成本很高"，且 xterm.js "更适合与后端服务器终端强交互的场景"。vsemstroka-vue 从第一天就是为中文输入（完整 IME composition 处理）与 Vue 组件嵌入设计的。

横向对照：

| 能力 | vsemstroka-vue | xterm.js | vue-command | vue-web-terminal | inquirer.js |
|---|---|---|---|---|---|
| 定位 | 命令行应用框架 | 终端模拟器 | 命令行应用 | 命令行应用 | Node CLI prompt |
| 浏览器开箱即用（无需后端 PTY） | ✅ | ❌ 需 node-pty/WS | ✅ | ✅ | ❌ 打包失败 |
| async/await prompt 流 | ✅ 8 个组件 | ❌ | ❌ 自行实现 | ❌ 回调式 | ✅（仅 Node） |
| select / confirm / input / password | ✅ | ❌ | ❌ | 部分 | ✅ |
| cascader / rate / slider | ✅ | ❌ | ❌ | ❌ | ❌ |
| 多步向导写法 | 顺序 await | — | 回调/状态机 | 回调嵌套 | 顺序 await（Node） |
| 中文 IME composition | ✅ 完整处理 | 需自行接入 | 未见文档 | 未知 | 不适用 |
| 输出区嵌 Vue 组件（Box/Text） | ✅ | ❌ | ✅ | ❌ | ❌ |
| 双工广播事件（WS 推送不被 prompt 吞掉） | ✅ publish/subscribe | 自行实现 | ❌ | ❌ | ❌ |
| 命令异常隔离（不崩溃继续可用） | ✅ 内置 | 不适用 | 部分 | ❌ | 不适用 |
| 输出环形缓冲 + rAF 合帧 | ✅ 内置 | ❌ | ❌ | ❌ | ❌ |
| ANSI 注入防护（用户文本中和） | ✅ 内置且测试背书 | 不适用 | ❌ | ❌ | ❌ |
| TypeScript 原生 / 严格类型 | ✅ | ✅ | ✅ | ❌ | ✅ |

最后一点差异无法写进表格：本包的高危/中危/低危三轮加固（prompt 重入保护、环形缓冲、背压合帧、Tab 无障碍、ANSI 注入真漏洞修复）全部有对应回归测试，当前 84/84 通过。鲁棒性不是口号，是测试文件里的断言。

## 特性

- **两种输入布局**：`inline`（Linux 终端风格，readline 接管屏幕最后一行）与 `bottom`（聊天风格，独立输入框）。
- **完整行编辑**：块状光标、ghost 灰色提词、Tab 循环候选、双 Tab 展开候选列表、↑↓ 历史回溯（localStorage 持久化，带 500 条上限与 1s 合并落盘）。
- **prompt 组件族**：`api.select` / `api.confirm` / `api.multiSelect` / `api.input` / `api.password` / `api.cascader` / `api.rate` / `api.slider`，统一 Ctrl+C / Esc 取消语义（抛 `PromptCancelled`）。
- **双工事件**：`api.publish` / `api.subscribe` 广播通道——websocket 推送在 prompt 活动期间也不会被吞掉；`api.print` 随时可写输出区。
- **鲁棒性**：命令 handler 抛异常只报错不崩溃；输出环形缓冲（默认 5000 行）防内存无界增长；输出按 requestAnimationFrame 合帧，高频推送不卡 UI。
- **自适应**：默认 `autoFit` 用 ResizeObserver 跟随容器尺寸换算行列数。
- **安全**：用户文本中的 ANSI 转义序列（`\x1b[2J` 等）一律中和为普通字形，杜绝终端注入。

## 快速上手：自定义命令

```vue
<script setup lang="ts">
import { h } from 'vue'
import { Box, Text, type CommandApi } from 'vsemstroka-vue'

async function onCommand(args: string[], api: CommandApi) {
  const [cmd = '', ...rest] = args
  if (cmd === 'hi') {
    api.render(h(Box, { border: 'round', padding: 1 }, {
      default: () => h(Text, { fg: '#00d7af' }, () => `Hello, ${rest.join(' ') || 'world'}!`),
    }))
  }
  if (cmd === 'ask') {
    const ok = await api.confirm('继续？', { defaultValue: false })
    api.print(ok ? '已确认' : '已取消')
  }
}
</script>

<template>
  <VsemStrokaTerminal :commands="['hi', 'ask']" @command="onCommand" />
</template>
```

`@command` 收到按空格分好的词数组（`add 购物` → `['add', '购物']`）。不传 `@command`/`:handler` 时内置一套 todo 演示命令：`add / list / done / delete / tags / input / cascader / rate / slider / pick / clear / help / exit`。

命令 handler 抛出普通异常时，终端打印红色 `✖ 命令执行出错: …` 并继续可用；抛出/穿透 `PromptCancelled` 则显示 `✖ 已取消 (esc|ctrl-c)`。

## CommandApi 参考

所有命令 handler 与 `@ready` 事件都会拿到同一个 `CommandApi` 实例：

| 方法 | 签名 | 说明 |
|---|---|---|
| `print` | `(text: string, style?: Style) => void` | 输出一行文本到对话区（多行字符串按 `\n` 拆分）。ANSI 转义被中和。 |
| `render` | `(vnode: VNode) => void` | 渲染 `<Box>`/`<Text>` 组件树到输出区，渲染完即提交。 |
| `clear` | `() => void` | 清空输出区（命令回显与结果）；输入历史保留。 |
| `select` | 见 [select](#select) | 单选 prompt，resolve 为 `value`。 |
| `confirm` | 见 [confirm](#confirm) | 确认 prompt，resolve 为布尔。 |
| `multiSelect` | 见 [multiSelect](#multiselect) | 多选 prompt，resolve 为 `value[]`。 |
| `input` | 见 [input / password / autocomplete](#input--password--autocomplete) | 文本输入，传 `querySearch` 即变 autocomplete。 |
| `password` | 见 [input / password / autocomplete](#input--password--autocomplete) | 掩码输入，值永不回显。 |
| `cascader` | 见 [cascader](#cascader) | 级联选择，resolve 为完整值路径。 |
| `rate` | 见 [rate](#rate) | 星级评分，resolve 为数值。 |
| `slider` | 见 [slider](#slider) | 滑块，resolve 为数值或 `[lo, hi]`。 |
| `openFile` | 见 [打开 / 保存文件](#打开--保存文件) | 打开本地文本文件；取消时 resolve 为 `null`。 |
| `saveFile` | 见 [打开 / 保存文件](#打开--保存文件) | 保存文本到本地文件；取消时 resolve 为 `null`。 |
| `publish` | `(name: string, payload?: unknown) => void` | 广播事件（不进按键队列，prompt 吞不掉）。 |
| `subscribe` | `(name: string, handler: (payload) => void) => () => void` | 订阅广播，返回退订函数。 |

`print` 的 `style` 参数（可选）：

```ts
interface Style {
  fg?: Color          // 前景色：'#rrggbb'、ANSI 16-255 数字、或 [r,g,b]
  bg?: Color          // 背景色，同上
  bold?: boolean
  dim?: boolean       // 降透明度
  italic?: boolean
  underline?: boolean
  strikethrough?: boolean
  inverse?: boolean   // 前景/背景互换
}

api.print('警告', { fg: '#ff5f5f', bold: true })
api.print('次要信息', { dim: true })
```

所有 prompt 方法失败时抛 `PromptCancelled`（`reason: 'esc' | 'ctrl-c'`），用 `isPromptCancelled(err)` 判断：

```ts
import { isPromptCancelled } from 'vsemstroka-vue'
try {
  const v = await api.select('选择', ['a', 'b'])
} catch (err) {
  if (isPromptCancelled(err)) api.print(`已取消 (${err.reason})`)
}
```

## 双工：websocket 与长连接

下行推送用广播通道，**prompt 活动期间照常渲染**（命令队列互不影响）：

```ts
// 在 @command handler 或任意业务代码里
const off = api.subscribe('ws-message', (payload) => {
  api.print(`[推送] ${JSON.stringify(payload)}`)
})

// websocket onmessage:
ws.onmessage = (e) => api.publish('ws-message', JSON.parse(e.data))

// 组件卸载时
off()
```

上行就是普通命令输入；prompt（select/rate/…）期间用户输入由 prompt 消费，其余推送与输出不受影响。输出写入默认按帧合并（rAF），1000 条/秒的推送也只产生每秒约 60 次 DOM 更新。

## Prompt 组件

### select

```ts
api.select(message, items, opts?): Promise<string>
```

单选列表，↑↓ 导航，Enter 提交选中项的 `value`。Esc/Ctrl+C 取消。

| 参数 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `message` | `string` | 必填 | 提示语，显示为 `? message` |
| `items` | `(string \| SelectItem)[]` | 必填 | 选项；字符串等价 `{ label, value }` |
| `opts.defaultValue` | `string` | — | 初始选中项的 `value` |
| `opts.searchable` | `boolean` | `false` | 打开后可键入字符过滤选项 |

```ts
// SelectItem：label 显示名，value 提交值，hint 右侧灰色提示
const os = await api.select('选择系统', [
  { label: 'Linux', value: 'linux', hint: '推荐' },
  { label: 'Windows', value: 'win' },
], { defaultValue: 'linux', searchable: true })
```

### confirm

```ts
api.confirm(message, opts?): Promise<boolean>
```

y/n 确认；Enter 提交默认值。

| 参数 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `message` | `string` | 必填 | 提示语 |
| `opts.defaultValue` | `boolean` | `true` | Enter 直接提交的默认值 |

### multiSelect

```ts
api.multiSelect(message, items, opts?): Promise<string[]>
```

空格勾选/取消，Enter 提交所有选中项的 `value[]`。

| 参数 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `message` | `string` | 必填 | 提示语 |
| `items` | `(string \| SelectItem)[]` | 必填 | 选项 |
| `opts.required` | `boolean` | `false` | `true` 时至少勾选一项才能提交 |

### input / password / autocomplete

```ts
api.input(message, opts?: InputOptions): Promise<string>
api.password(message, opts?): Promise<string>
```

| 参数（InputOptions） | 类型 | 默认 | 说明 |
|---|---|---|---|
| `initialValue` | `string` | `''` | 初始文本 |
| `required` | `boolean` | `false` | 空值不可提交，提示 `值不能为空` |
| `validate` | `(value) => string \| true` | — | 校验；返回字符串即错误提示（红色显示，可重新输入），`true` 通过 |
| `querySearch` | `(q: string, cb) => void` | — | **传入后升级为 autocomplete**：异步返回建议列表 |
| `debounce` | `number` | `300` | querySearch 防抖毫秒 |
| `hideLoading` | `boolean` | `false` | `true` 时不显示加载行 |
| `loadingText` | `string` | `加载中…` | 加载行文案 |
| `header` / `footer` | `string` | — | 建议列表上/下方的提示行 |
| `renderItem` | `(item, active) => string \| VNode` | — | 自定义建议行渲染 |

password 额外参数：`maskChar`（掩码字符，默认 `*`）；输入内容**永不回显**，提交后回显行只显示掩码。

```ts
// 普通输入 + 校验
const name = await api.input('名字', {
  required: true,
  validate: (v) => (/^[a-z]+$/i.test(v) ? true : '仅允许字母'),
})

// 掩码输入
const token = await api.password('访问令牌', { maskChar: '•' })

// 自动补全：querySearch(queryString, cb) 异步/同步均可
const tool = await api.input('搜索前端工具', {
  querySearch: (q, cb) =>
    fetch(`/api/search?q=${encodeURIComponent(q)}`)
      .then((r) => r.json()).then((items) => cb(items)).catch(() => cb([])),
  debounce: 300,
  loadingText: '搜索中…',
  header: '── 工具列表 ──',
  footer: '↑↓ 选择，Enter 提交',
})
```

建议项支持 `string` 或 `{ value, label?, hint? }`（`value` 为提交值，`label` 显示名，`hint` 右侧灰色提示）。建议面板打开时 Enter 选中高亮项，否则提交原始输入；Esc 取消。

### cascader

```ts
api.cascader(message, options, opts?): Promise<string[]>
```

逐级下钻嵌套选项（语义仿 Element-Plus `<el-cascader>`），提交叶子节点的**完整值路径**。

| 参数 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `message` | `string` | 必填 | 提示语 |
| `options` | `CascaderOption[]` | 必填 | 树形选项：`{ label, value, hint?, children? }`，`children` 非空即为分支 |
| `opts.placeholder` | `string` | `请选择` | 未选择时的占位提示 |
| `opts.separator` | `string` | `/` | 回显行的路径分隔符 |

键盘操作：↑↓ 当前层导航 · →/Enter 进入下一层 · ←/Backspace 返回上一层 · 叶子节点 Enter 提交；Esc 取消。bottom 模式为多列面板，点击列内选项即下钻/提交。

```ts
const path = await api.cascader('选择技术栈', [
  { label: '前端', value: 'frontend', children: [
    { label: 'Vue', value: 'vue' },
    { label: 'React', value: 'react' },
  ]},
  { label: '后端', value: 'backend', children: [{ label: 'Go', value: 'go' }] },
])
// 选中 前端 → Vue 后 path === ['frontend', 'vue']
```

### rate

```ts
api.rate(message, opts?: RateOptions): Promise<number>
```

星级评分（语义仿 Element-Plus `<el-rate>`），resolve 为数值（0..max，保留 1 位小数）。

| 参数（RateOptions） | 类型 | 默认 | 说明 |
|---|---|---|---|
| `initialValue` | `number` | `0` | 初始评分 |
| `max` | `number` | `5` | 星星数 |
| `step` | `number` | `1` | 箭头键步进，支持 `0.1` / `0.5` / `1` |
| `allowHalf` | `boolean` | `false` | 旧写法，等价 `step: 0.5`；设置 `step` 时忽略 |
| `showText` | `boolean` | `false` | 星旁显示文案（来自 `texts`/`textsFn`） |
| `texts` | `string[]` | 极差/失望/一般/满意/惊喜 | 按星级的静态文案数组 |
| `textsFn` | `(value) => string` | — | 动态文案回调，可用条件语句自由组合；优先于 `texts` |
| `showScore` | `boolean \| string` | `false` | 显示数字分值；`true` 为 `{value} 分`，或传模板如 `'分值 {value}'` |
| `scoreTemplate` | `string` | `{value} 分` | `showScore: true` 时的模板 |
| `colors` | `[string, string, string]` | `#f7ba2a` 系 | 低/中/高三档星星颜色 |
| `voidColor` | `string` | `#c0c4cc` | 空星颜色 |
| `required` | `boolean` | `false` | `true` 时 0 分不可提交（提示 `请先评分`） |

键盘操作：←→/↑↓ 按 `step` 步进（星星旁**常驻显示当前得分**，如 `2.8`）· 直接键入数字/`.` 草稿输入（`输入: 4.6▏` 实时预览，Enter 提交，**不受 step 对齐约束**）· Backspace 编辑草稿或清零 · Enter 确认；Esc 取消。bottom 模式点击星星直接设定分值。

```ts
const score = await api.rate('给本次体验打分', {
  step: 0.1,
  showText: true,
  textsFn: (v) => (v >= 4.5 ? '超赞，强烈推荐！' : v >= 3 ? '还不错' : '需要改进'),
})
```

### slider

```ts
api.slider(message, opts?: SliderOptions): Promise<number | [number, number]>
```

滑块选择（语义仿 Element-Plus `<el-slider>`），`range: true` 时 resolve 为 `[lo, hi]`。

| 参数（SliderOptions） | 类型 | 默认 | 说明 |
|---|---|---|---|
| `min` | `number` | `0` | 最小值 |
| `max` | `number` | `100` | 最大值 |
| `step` | `number` | `1` | 步进粒度；箭头键吸附到 step 的倍数 |
| `range` | `boolean` | `false` | 双滑块范围模式 |
| `initialValue` | `number \| [number, number]` | `min` / `[min, max]` | 初始值 |
| `unit` | `string` | `''` | 显示值后的单位（如 `%`、`kg`） |
| `required` | `boolean` | `false` | `true` 时未调整不可提交（提示 `请先调整滑块`） |

键盘操作：←→/↑↓ 按 `step` 步进（Shift ×10 大步）· Home/End 跳边界 · 直接键入数字（`输入: 450▏`，Enter 提交，不受 step 对齐约束）· 范围模式 Tab 切换左/右端点（端点不可交叉）· Enter 确认；Esc 取消。bottom 模式渲染真实 DOM 轨道，点击轨道直接定位（自动选最近端点）。

```ts
const volume = await api.slider('音量', { min: 0, max: 100, unit: '%' })          // 单值
const gear = await api.slider('档位', { min: 0, max: 100, step: 25 })             // 离散
const [lo, hi] = await api.slider('价格区间', {
  min: 0, max: 1000, step: 50, range: true, initialValue: [200, 800], unit: '元',
})
```

## 打开 / 保存文件

`api.openFile` 打开本地文本文件，`api.saveFile` 保存文本到本地文件。两者优先走 File System Access API（Chromium 系的真原生对话框，保存可直接写入用户选中的文件），其余浏览器回退到隐藏 `<input type="file">` 与 `<a download>` 下载。用户取消对话框时 resolve 为 `null`（这是正常结果，不抛 `PromptCancelled`）：

```ts
async function onCommand(args: string[], api: CommandApi) {
  const [cmd = ''] = args

  if (cmd === 'open') {
    const file = await api.openFile({ accept: '.txt,.md,.json,.csv' })
    if (!file) return api.print('已取消', { dim: true })
    api.print(`已打开 ${file.name}（${file.file.size} 字节）`)
    api.print(file.text.split('\n').slice(0, 5).join('\n'), { dim: true })
  }

  if (cmd === 'save') {
    const saved = await api.saveFile('要写入的内容', { name: 'notes.txt' })
    if (!saved) return api.print('已取消', { dim: true })
    api.print(`已保存 ${saved.name}`)
  }
}
```

| 参数 | 说明 |
|---|---|
| `openFile({ accept })` | `accept` 如 `'.txt,.md'` 或 `'text/plain'`，透传给对话框的文件类型过滤；省略时不过滤 |
| `saveFile(text, { name, accept })` | `name` 为建议文件名（默认 `untitled.txt`），`accept` 限定保存类型 |

`openFile` 的 resolve 值为 `{ name, text, file }`：`text` 是按 UTF-8 解码的内容，`file` 是原始 `File` 对象（可取 `size` / `type` / `lastModified`）。注意两点边界：回退到下载的浏览器里，"另存为"被取消无法探测，`saveFile` 恒 resolve 文件名；回退打开的输入框在 Chrome 113+ 才有 `cancel` 事件，更老的浏览器取消时 promise 保持 pending。

## 输入模式

```vue
<VsemStrokaTerminal input-mode="inline" />  <!-- 默认：终端风格 -->
<VsemStrokaTerminal input-mode="bottom" />  <!-- 聊天风格 -->
```

- `inline`：readline 接管屏幕最后一行，`❯ <输入>` 原地编辑，prompt 组件接管整屏。
- `bottom`：独立输入框固定在输出区下方，Enter 提交后 `❯ <输入>` 回显到对话区；prompt 在输入框中完成，建议/评分/滑块面板浮动在输入框上方，支持鼠标点击。

## 组件 Props

| Prop | 类型 | 默认 | 说明 |
|---|---|---|---|
| `prompt` | `string` | `'❯ '` | 输入行提示符（inline） |
| `commands` | `string[]` | 内置命令名 | 第一词补全候选 |
| `hotwords` | `string[]` | `['购物', '工作', '学习', '整理']` | 第二词起补全候选 |
| `historyKey` | `string` | `'vsemstroka:history'` | localStorage 历史键 |
| `columns` / `rows` | `number` | `80` / `24` | 初始行列（`autoFit` 开启时作为测量失败的下限回退） |
| `autoFit` | `boolean` | `true` | ResizeObserver 跟随容器尺寸换算行列 |
| `welcome` | `string \| boolean \| (() => string \| Promise<string>) \| { file: Blob } \| { url: string }` | `true` | 欢迎头部，`false` 关闭；异步来源失败回退默认文案 |
| `background` / `color` | `string` | `'#0f1419'` / `'#e6e6e6'` | 背景与默认前景色 |
| `autoFocus` | `boolean` | `true` | 挂载后聚焦输入 |
| `inputMode` | `'inline' \| 'bottom'` | `'inline'` | 输入布局 |
| `injectStyles` | `boolean` | `true` | 挂载时注入内置样式表；自管 CSS 时设 `false`（见[样式定制](#样式定制)） |
| `handler` | `(args: string[], api: CommandApi) => void \| Promise<void>` | — | 等价 `@command` 的 prop 写法 |
| `suggest` | `(input: string, cursor: number) => Completion[]` | — | 旧版 prop 提词回调，推荐 `@completion` |

## 事件

`VsemStrokaTerminal` 声明了 4 个事件（Vue 模板中用 `@事件名` 监听，也可用对应 `onXxx` prop 传入）：

### @command

```ts
(args: string[], api: CommandApi) => void | Promise<void>
```

用户每提交一行命令时触发。`args` 是按空白拆分的词数组（`add 购物` → `['add', '购物']`），`api` 是 CommandApi 实例。

| 要点 | 说明 |
|---|---|
| await 语义 | **handler 返回的 Promise 会被终端 await**：prompt 结束前 readline 不会重新接管输入行，保证按键不被瓜分 |
| 异常隔离 | handler 抛普通异常只打印红色 `✖ 命令执行出错: …`，终端继续可用；抛 `PromptCancelled` 显示 `✖ 已取消` |
| 优先级 | `handler` prop 与 `@command` 同时存在时**都执行**（先 `@command` 后 `handler`）；都不传则回退到内置 todo 演示命令 |
| 内置命令 | `exit` 由终端内部处理（打印 `再见！` 并触发 `@exit`），`help`/`clear` 由演示命令集处理 |

等价 prop 写法：`<VsemStrokaTerminal :handler="onCommand" />`。

### @completion

```ts
(args: string[], prefix: string) => string[] | Completion[] | Promise<...>
```

自定义提词回调。`args` 是光标前已输入完整的词数组，`prefix` 是正在输入的词。

| 要点 | 说明 |
|---|---|
| 完全替换 | 传入后**内置命令/热词补全源被移除**，提词完全由你决定 |
| 作用范围 | 同时作用于 ghost 灰色提词、Tab 循环候选、双 Tab 展开的候选列表 |
| 返回项 | `string`（等价 `{ label }`）或 `{ label, value?, hint?, insert? }`；`hint` 显示在行右侧，`insert` 覆盖 Tab 采纳时插入的文本 |
| 异步 | 返回 Promise 也可以，等待期间显示加载态（inline 模式） |

等价 prop 写法：`:suggest="(input, cursor) => …"`（旧版，签名不同——收原始输入串和光标位置；推荐用 `@completion`）。

### @ready

```ts
(api: CommandApi) => void
```

终端初始化完成时触发一次（欢迎语打印之后、readline loop 启动之前）。适合做启动期工作：打印横幅、`api.subscribe` 订阅 ws 推送、立即执行一条内置命令。

### @exit

```ts
() => void
```

用户输入 `exit` 时触发（终端先打印 `再见！`）。适合在这里做清理：关闭 websocket、保存状态。事件触发后终端停止读入，组件随后可被卸载。

### 事件与底层总线的关系

`@command`/`@completion`/`@ready`/`@exit` 是组件级的 Vue 事件，与内部 EventBus 的 `publish`/`subscribe` 是两套体系：

- 组件事件用于**应用集成**（命令、补全、生命周期）；
- `api.publish`/`api.subscribe` 用于**运行时数据流**（服务器推送、跨模块广播），不经过 Vue 事件系统。

```vue
<script setup lang="ts">
import { h } from 'vue'
import { Box, Text, type CommandApi } from 'vsemstroka-vue'

function onReady(api: CommandApi) {
  // 启动期：订阅推送 + 打印横幅
  api.subscribe('ws-message', (p) => api.print(`[推送] ${JSON.stringify(p)}`, { dim: true }))
  api.render(h(Box, { border: 'round' }, { default: () => h(Text, {}, () => '运维控制台就绪') }))
}

async function onCommand(args: string[], api: CommandApi) {
  const [cmd = '', ...rest] = args
  if (cmd === 'deploy') {
    const env = rest[0] ?? await api.select('部署环境', ['staging', 'production'])
    const ok = await api.confirm(`确认部署到 ${env}？`, { defaultValue: false })
    if (ok) api.print(`部署 ${env} 中…`, { fg: '#00d7af', bold: true })
  }
}
</script>

<template>
  <VsemStrokaTerminal
    :commands="['deploy', 'status']"
    @ready="onReady"
    @command="onCommand"
    @completion="onCompletion"
    @exit="onExit"
  />
</template>
```

## 双工与性能说明

- 输出写入按 requestAnimationFrame 合帧：同一帧内的任意多次 `api.print` / 推送合并为一次 DOM 更新；`clear` 与 prompt 提交路径同步刷写，不受合帧影响。
- 输出区环形缓冲默认 5000 行（`maxCommittedLines` 可在 `DomScreen` 上配置），长连接日志不会撑爆内存。
- 历史记录 500 条上限、去重，1s 防抖合并写 localStorage。

## 底层机制

如果你要在这个终端之上构建长连接应用、自定义 prompt，或只是想确认它的行为边界，这一节解释它内部是怎么工作的。

### 架构分层

```
┌─────────────────────────────────────────────┐
│ vsemstroka-vue（本包）                        │
│  VsemStrokaTerminal 组件 + CommandApi        │
│  DomScreen（Cell[][] → DOM，rAF 合帧）        │
├─────────────────────────────────────────────┤
│ @hmnk/components                       │
│  prompt 组件（Select/Rate/Slider…）           │
├─────────────────────────────────────────────┤
│ @hmnk/readline                         │
│  ReadlineSession（行编辑/补全/历史）           │
├─────────────────────────────────────────────┤
│ @hmnk/core                             │
│  EventBus / ScreenCoordinator / CellBuffer   │
└─────────────────────────────────────────────┘
```

浏览器侧与 Node 终端侧复用同一套核心：core 输出的不是字符串而是 `Cell[][]`（带样式的单元格矩阵），DomScreen 把帧渲染为 DOM 行、终端版渲染为 ANSI——所以两者的键盘语义、prompt 行为完全一致。

### EventBus：单消费者命令队列 + 广播通道

整个输入系统的核心是一个**双语义事件总线**，理解它就理解了框架的并发模型：

**通道一：命令队列（单消费者）**。用户的每次按键经 `parseKeypress` 解析后进入先进先出队列，由**唯一的**消费者通过 `await bus.next()` 逐个取走：

- 空闲时，消费者是 readline loop（处理行编辑）；
- 一旦命令 handler 里 `await api.select(...)`，prompt 通过 `runPrompt` 成为新消费者，按键全部由它处理；
- 提交/取消后控制权交还 readline。

这个「单消费者互斥」模型保证按键永远不会被两个组件同时瓜分（比如 prompt 和输入行各拿到一半字符）。它是互斥的根源，也是限制：**在队列里广播事件，必然被当前消费者吃掉**。

**通道二：广播（多消费者）**。`api.publish(name, payload)` 走的是完全独立的路径——同步扇出给所有 `api.subscribe(name, …)` 订阅者，**不进命令队列**，所以：

- prompt 活动期间推送照常到达（这就是 websocket 下行必须走它的原因）；
- 订阅者抛异常被 try/catch 隔离，只打 console.error，不影响其他订阅者和主流程；
- `subscribeAll(handler)` 可监听所有广播事件。

一句话选型：**用户交互走队列（emit 语义），服务器推送走广播（publish 语义）**。把 ws 消息灌进命令队列是使用本框架最常见的错误——它们会被活动中的 prompt 静默吞掉。

```
键盘 ──parseKeypress──▶ [命令队列] ──next()──▶ readline 或 runPrompt（唯一消费者）
                                                      │
ws.onmessage ──api.publish──▶ 同步扇出 ──▶ api.subscribe 的所有回调（互不干扰）
```

### runPrompt 与重入保护

`api.select()` 等 prompt 的实现：`runPrompt(component, props, { bus, coordinator })` 挂载组件 → 循环 `await bus.next()` → 把按键交给组件的 `handleKey` → submit/cancel 时提交渲染块并 resolve Promise。两个内置保证：

- **重入保护**：同一时刻只允许一个 prompt 活动。在第一个 prompt 未完成时启动第二个会立即抛错（`A prompt is already active…`），而不是让两者静默瓜分按键。在命令 handler 里写 `await api.input(...); await api.confirm(...)` 是安全的——顺序 await 即可；**不要**用 `Promise.all` 并发启动两个 prompt。
- **异常安全**：`runPrompt` 的清理逻辑（释放输入行、恢复光标）放在 finally 里，prompt 因任何原因退出都不会泄漏屏幕所有权。

### 渲染管线

- **帧模型**：所有输出先变成 `Cell[][]`（字符 + 样式 + 宽度的矩阵），再整帧 diff。终端版只发送变化的单元格（ANSI diff），浏览器版只更新 HTML 变化的行。
- **合帧**：DomScreen 的 `appendText`/`commitActiveBlock` 用 requestAnimationFrame 合并——同一帧内 1000 次 `api.print` 只触发一次 DOM 写入。需要立即看到输出时（prompt 提交、`clear`）走同步 flush 路径。
- **屏幕分区**：ScreenCoordinator 把屏幕分成「已提交输出区（committed）+ 活动块（active，prompt 正在渲染的部分）+ 输入行（inputLines）」三段，prompt 渲染在活动块，提交后整体并入输出区——这就是 prompt 完成后星星/滑块面板变成对话历史一行的机制。
- **输出上限**：committed 区是环形缓冲（默认 5000 行，可配），超出即丢弃最老的行。

### 历史与持久化

`BrowserHistory` 包装 readline 的 `History`：500 条上限、连续去重；`add` 后 1s 防抖合并写 localStorage（避免每条命令一次同步 IO），组件卸载时 flush 一次。旧版本遗留的超标数据在 load 时自动裁剪。

### 输入与 IME

keydown → `keyboardEventToKeypress` 结构化解析（区分 key/修饰符/字符），文本粘贴与中文 IME 走 composition/input 事件 → `textToKeypresses` 逐字符合成。两条路径最终都汇入同一个命令队列，所以 IME 组合期间不会误触发快捷键。焦点在终端内且输入行为空时 Tab 放行给浏览器（页面焦点导航），有内容时才被补全拦截。

## 无障碍与键盘

终端聚焦时按键由终端接管；**输入行为空时 Tab 不被拦截**，页面焦点导航可正常跳出终端。中文 IME（composition 事件）完整支持。

## 文案定制

框架所有界面文案集中在一个常量文件，只提供中文——需要其他语言直接修改包内 `src/messages.ts`（`UI_MESSAGES` / `DEMO_MESSAGES`）后重新构建，或 fork 后维护：

```ts
import { UI_MESSAGES, DEMO_MESSAGES } from 'vsemstroka-vue'  // 也可运行时引用
```

## 样式定制

组件默认在挂载时向 `<head>` 注入一段内置样式表（`<style id="vsemstroka-vue-styles">`），包含终端容器、inline/bottom 输入布局、补全弹层、cascader / rate / slider 等全部类名，因此开箱即用、无需 import CSS。所有样式类都以 `vsemstroka-` / `vs-` 前缀隔离，不会污染你的页面，你可以随时用自己的规则覆盖。

三种定制方式，按投入从小到大：

**方式一：直接覆盖（推荐，零配置）**

内置样式是普通 CSS 规则，在你的全局样式表里写同选择器规则即可覆盖（加载顺序靠后者胜出，相同优先级下你的样式在组件之后加载即可）：

```css
/* your-theme.css */
.vsemstroka-terminal { background: #1a1b26; font-size: 15px; border-radius: 12px; }
.vs-bottom-bar { border-color: #565f89; }
.vs-bottom-suggestions .vs-suggest-item.active { color: #7dcfff; }
.vs-slider-fill { background: #bb9af7; }
```

**方式二：`cssWith()` 生成定制样式表**

用 `defaultCss()` 拿到内置样式全文、`cssWith()` 把覆盖规则追加在默认样式之后（后规则胜出），再通过 `ensureStyles(doc, css)` 注入：

```ts
import { cssWith, ensureStyles } from 'vsemstroka-vue'

ensureStyles(document, cssWith([
  '.vsemstroka-terminal { background: #1a1b26; }',
  '.vs-rate-caption { color: #ff9e64; }',
]))
```

**方式三：完全接管**

不需要内置样式时设 `injectStyles: false`，组件跳过注入，CSS 完全由你管理——可以复制 `defaultCss()` 的输出作为起点改，也可以从零写（保持 `.vsemstroka-` / `.vs-` 类名结构即可）：

```vue
<template>
  <VsemStrokaTerminal :inject-styles="false" />
</template>
```

```ts
import { defaultCss, ensureStyles } from 'vsemstroka-vue'
// 从默认样式出发修改后注入自己的版本
ensureStyles(document, defaultCss().replace('#0f1419', '#1a1b26'))
```

主要类名速查：

| 类名 | 作用 |
|---|---|
| `.vsemstroka-terminal` | 终端容器（背景、字体、圆角、内边距） |
| `.vsemstroka-screen` / `.vs-row` / `.vs-cursor` | 输出区行与光标闪烁 |
| `.vs-bottom-bar` / `.vs-bottom-input` / `.vs-bottom-prompt` | bottom 输入框 |
| `.vs-bottom-suggestions` 及其子项 | 补全/建议弹层 |
| `.vs-cascader-column` / `.vs-cascader-item` | cascader 级联列 |
| `.vs-rate-star` / `.vs-rate-caption` / `.vs-rate-score` | rate 评分 |
| `.vs-slider-track` / `.vs-slider-fill` / `.vs-slider-handle` | slider 滑块 |

相关导出：`ensureStyles(doc?, css?)`、`defaultCss()`、`cssWith(overrides: string[])`（均从包根导出）。`ensureStyles` 按 `STYLE_ID` 幂等——已注入时不再重复，多实例/多次调用安全。

## WASM wrapper 模式

核心纯计算逻辑（行编辑、尺寸换算、命令分词、光标 token、模糊评分）下沉为 AssemblyScript 编译的 WASM 内核（`wasm/assembly/`），Vue/DOM 层通过 JS wrapper 调用。二进制以 base64 内嵌到产物中，不依赖外部 `.wasm` 文件、加载器或 CDN，CSP 严格环境也能工作。

导入分两层：

| 层 | 导入 | 作用 |
|---|---|---|
| 兼容底线 | `wasi_snapshot_preview1.fd_write` / `fd_read` | 任何 WASI runtime 都能实例化并驱动文本 I/O；浏览器 wrapper 将 fd 1/2 转发到 `api.print` |
| 应用对接 | `host.api_print` / `api_prompt` / `api_publish` / `api_subscribe` | 真正对接 `CommandApi` 的自定义宿主导入；`api_prompt` 为异步桥，结果经 `kernel_on_prompt_result` 回传 |

组件挂载后异步升级到 WASM 内核（初始同步使用等价 JS 实现，保证 `@ready` 时序不变；WASM 不可用时自动降级）。可以通过 `createKernel` 直接使用：

```ts
import { createKernel, PROMPT_KIND } from 'vsemstroka-vue'

const kernel = await createKernel({
  print: (text) => api.print(text),
  prompt: async (kind, message, payload) => {
    if (kind === PROMPT_KIND.CONFIRM) return String(await api.confirm(message))
    return ''
  },
  publish: (name, payload) => api.publish(name, payload),
  subscribe: (name, handler) => api.subscribe(name, handler),
})

// WASM 侧计算，与 JS 实现语义一致
kernel.applyAction(state, { type: 'insert', text: '购物' })
kernel.computeFit({ width: 800, height: 384, cellWidth: 8, lineHeight: 16 })
kernel.splitCommand('add 购物')
```

### WASM 导入示例（宿主侧）

模块声明的 `import` 段包含 `wasi_snapshot_preview1` 兼容底线与 `host.*` 自定义导入。`createKernel()` / `WasmKernel.create()` 已自动实现这些导入；若要在自己的 WASI runtime 或自定义宿主中实例化 `src/wasm/vsemstroka-core.wasm`，按如下方式提供导入对象：

```ts
const dec = new TextDecoder()
const enc = new TextEncoder()
let requestSeq = 0
let subscribeSeq = 0

async function instantiateWasm(wasmUrl: string, api: CommandApi) {
  const { instance } = await WebAssembly.instantiate(
    await (await fetch(wasmUrl)).arrayBuffer(),
    {
      // 兼容底线：任何 WASI runtime 都能提供；fd 1/2 接到 api.print
      wasi_snapshot_preview1: {
        fd_write: (fd, iovs, iovsLen, nwritten) => {
          if (fd !== 1 && fd !== 2) return 8 // EBADF
          const view = new DataView(instance.exports.memory.buffer)
          let text = ''
          for (let i = 0; i < iovsLen; i++) {
            const ptr = view.getUint32(iovs + i * 8, true)
            const len = view.getUint32(iovs + i * 8 + 4, true)
            text += dec.decode(new Uint8Array(instance.exports.memory.buffer, ptr, len))
          }
          api.print(text)
          view.setUint32(nwritten, enc.encode(text).length, true)
          return 0
        },
        fd_read: (_fd, _iovs, _iovsLen, nread) => {
          new DataView(instance.exports.memory.buffer).setUint32(nread, 0, true)
          return 0 // EOF
        },
      },
      // 应用对接：自定义宿主导入，直接桥接 CommandApi
      host: {
        api_print: (ptr, len) => {
          api.print(dec.decode(new Uint8Array(instance.exports.memory.buffer, ptr, len)))
        },
        api_prompt: (kind, msgPtr, msgLen, payloadPtr, payloadLen) => {
          const mem = instance.exports.memory.buffer
          const message = dec.decode(new Uint8Array(mem, msgPtr, msgLen))
          const payload = dec.decode(new Uint8Array(mem, payloadPtr, payloadLen))
          const id = ++requestSeq
          // 按 kind 分发到 api.select / confirm / input / password；此处简化为 confirm
          // 异步结果由宿主回传进 WASM（对应 kernel_on_prompt_result）
          Promise.resolve(api.confirm(message)).then((ok) => {
            const bytes = enc.encode(String(ok))
            const out = instance.exports.alloc(bytes.length)
            new Uint8Array(instance.exports.memory.buffer, out, bytes.length).set(bytes)
            instance.exports.kernel_on_prompt_result(id, out, bytes.length)
          })
          return id
        },
        api_publish: (namePtr, nameLen, payloadPtr, payloadLen) => {
          const mem = instance.exports.memory.buffer
          const name = dec.decode(new Uint8Array(mem, namePtr, nameLen))
          const payload = dec.decode(new Uint8Array(mem, payloadPtr, payloadLen))
          api.publish(name, JSON.parse(payload))
        },
        api_subscribe: (namePtr, nameLen) => {
          const mem = instance.exports.memory.buffer
          const name = dec.decode(new Uint8Array(mem, namePtr, nameLen))
          return ++subscribeSeq // 实际实现中保存 api.subscribe(name, handler) 的退订函数
        },
      },
      env: {
        abort: () => { throw new Error('vsemstroka-wasm-core: abort') },
      },
    },
  )
  return instance
}
```

说明：`iovs` 是 WASI preview1 的 `iovec` 数组（每项为小端 `u32 ptr` + `u32 len`）；字符串统一按 UTF-8 传输，光标与索引按 Unicode 码点计。`api_prompt` 的 `kind` 对应 `PROMPT_KIND`（1 select / 2 confirm / 3 input / 4 password）。

修改 `wasm/assembly/` 后需重新生成二进制与内嵌模块：

```bash
pnpm --filter vsemstroka-vue build:wasm   # asc → src/wasm/vsemstroka-core.wasm + kernelBinary.ts
```

## 构建

```bash
pnpm --filter vsemstroka-vue build   # 自动 build:wasm，然后 tsdown 打包 dist/（ESM + d.ts）
```

## 相关包

- [`@hmnk/core`](https://www.npmjs.com/package/@hmnk/core) — 终端渲染运行时（双缓冲、布局、ANSI、Vue custom renderer）
- [`@hmnk/readline`](https://www.npmjs.com/package/@hmnk/readline) — 命令式行编辑器（历史、补全、ghost）
- [`@hmnk/components`](https://www.npmjs.com/package/@hmnk/components) — 终端 prompt 组件（Vue 组件形态）

## License

[MIT](../LICENSE)
