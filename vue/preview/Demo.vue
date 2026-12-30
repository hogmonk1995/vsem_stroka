<script setup lang="ts">
import { h } from 'vue'
import { Box, Text, VsemStrokaTerminal, type CommandApi, type OpenedFile } from '../src/index.js'
import type { AutocompleteSuggestion } from '../src/index.js'

// 自定义欢迎头部：回调形式（也支持字符串 / { file: Blob } / { url }）
const welcome = () => [
  'VsemStroka — api.* 演示终端',
  '',
  '  print / render   输出文本与 <Box>/<Text> 组件树',
  '  select / confirm / multiSelect / input / password   交互 prompt',
  '  autocomplete     自动补全输入（远程搜索演示）',
  '  cascader          级联选择演示',
  '  rate              评分演示',
  '  slider            滑块演示（单值/离散/范围）',
  '  open / save      打开 / 保存本地文件',
  '  clear            清屏（历史保留，↑ 可找回）',
  '',
  '输入 help 查看命令列表，Tab 提词，→ 采纳建议',
].join('\n')

// open 命令记住最近打开的文件，save 命令默认回存它
let lastOpened: OpenedFile | null = null

// onCommand: 按空格分好的词数组，如 `select` → ['select']
async function onCommand(args: string[], api: CommandApi): Promise<void> {
  const [cmd = ''] = args

  // api.print — 纯文本输出（支持 Style）
  if (cmd === 'print') {
    api.print('普通文本')
    api.print('绿色加粗', { fg: '#00d7af', bold: true })
    api.print('暗淡文本', { dim: true })
    return
  }

  // api.render — 渲染 <Box>/<Text> 组件树（边框、对齐、颜色）
  if (cmd === 'render') {
    api.render(h(Box, { border: 'round', padding: 1 }, {
      default: () => [
        h(Text, { fg: '#00d7af', bold: true }, () => 'api.render'),
        h(Text, () => '复用终端布局引擎，把 Vue 组件树渲染为字符画'),
        h(Text, { dim: true }, () => '支持 border: round | single | double'),
      ],
    }))
    return
  }

  // api.select — 单选（↑↓ 移动，可输入过滤）
  if (cmd === 'select') {
    const value = await api.select('选择部署环境', ['dev', 'staging', 'production'])
    api.print(`✔ 部署到 ${value}`)
    return
  }

  // api.confirm — 是/否确认（Enter 取默认值）
  if (cmd === 'confirm') {
    const ok = await api.confirm('确认发布到生产环境？', { defaultValue: false })
    api.print(ok ? '✔ 已发布' : '✖ 已取消')
    return
  }

  // api.multiSelect — 多选（空格勾选）
  if (cmd === 'multiSelect') {
    const tags = await api.multiSelect('选择标签', ['bug', 'feature', 'docs', 'chore'])
    api.print(`✔ 标签: ${tags.length ? tags.join(', ') : '(无)'}`)
    return
  }

  // api.input — 行内输入（required / validate）
  if (cmd === 'input') {
    const name = await api.input('你的名字', {
      required: true,
      validate: (v) => (/^[a-z]+$/.test(v) ? true : '仅允许小写字母'),
    })
    api.print(`✔ 你好, ${name}`)
    return
  }

  // api.password — 掩码输入（maskChar 自定义，默认 *，永不回显）
  if (cmd === 'password') {
    const token = await api.password('访问令牌', {
      required: true,
      validate: (v) => (v.length >= 6 ? true : '至少 6 位'),
    })
    api.print(`✔ 令牌已保存（长度 ${token.length}）`)
    return
  }

  // api.input + querySearch — Autocomplete（Element-Plus fetch-suggestions 形式）
  if (cmd === 'autocomplete') {
    // 模拟远程搜索：debounce 后 cb 返回建议（支持异步）
    const remoteSearch = (q: string): Promise<AutocompleteSuggestion[]> =>
      new Promise((resolve) => {
        setTimeout(() => {
          const all: AutocompleteSuggestion[] = [
            { value: 'vue', label: 'Vue.js', hint: '渐进式框架' },
            { value: 'vite', label: 'Vite', hint: '下一代构建工具' },
            { value: 'vitest', label: 'Vitest', hint: 'Vite 测试框架' },
            { value: 'typescript', label: 'TypeScript', hint: 'JS 超集' },
            { value: 'pnpm', label: 'pnpm', hint: '快速包管理器' },
          ]
          resolve(all.filter((item) => item.value.includes(q.toLowerCase())))
        }, 200)
      })
    const pick = await api.input('搜索前端工具', {
      querySearch: (q, cb) => { void remoteSearch(q).then(cb) },
      debounce: 300,
      header: '— 前端工具（输入过滤，↑↓ 选择，Enter 采纳）—',
      footer: '— 远程搜索演示 —',
      loadingText: '搜索中…',
    })
    api.print(`✔ 选择了: ${pick}`)
    return
  }

  // api.cascader — 级联选择：逐级下钻，提交完整值路径
  if (cmd === 'cascader') {
    const path = await api.cascader('选择技术栈', [
      {
        label: '前端', value: 'frontend', hint: '浏览器',
        children: [
          { label: 'Vue', value: 'vue', hint: '渐进式框架' },
          { label: 'React', value: 'react', hint: 'UI 库' },
        ],
      },
      {
        label: '后端', value: 'backend',
        children: [
          { label: 'Node.js', value: 'node' },
          { label: 'Go', value: 'go' },
        ],
      },
    ])
    api.print(`✔ 技术栈路径: ${path.join(' / ')}`)
    return
  }

  // api.rate — 评分：←→ 按 step 调整，可直接输入分数，textsFn 自定义文案
  if (cmd === 'rate') {
    const value = await api.rate('给本次体验打分', {
      step: 0.1,
      showText: true,
      textsFn: (v) => (v >= 4.5 ? '超赞，强烈推荐！' : v >= 4 ? '很棒' : v >= 3 ? '还不错' : v >= 2 ? '一般般' : '需要改进'),
    })
    api.print(`✔ 评分: ${value}`)
    return
  }

  // api.slider — 滑块：基础单值 / step 离散 / range 范围
  if (cmd === 'slider') {
    const volume = await api.slider('音量', { min: 0, max: 100, unit: '%' })
    api.print(`✔ 音量: ${volume}%`)
    const gear = await api.slider('风扇档位', { min: 0, max: 100, step: 25, unit: '%' })
    api.print(`✔ 风扇档位: ${gear}%`)
    const [lo, hi] = await api.slider('价格区间', { min: 0, max: 1000, step: 50, range: true, initialValue: [200, 800], unit: '元' })
    api.print(`✔ 价格区间: ${lo} - ${hi} 元`)
    return
  }

  // api.openFile — 打开本地文本文件（原生对话框，取消返回 null）
  if (cmd === 'open') {
    const file = await api.openFile({ accept: '.txt,.md,.json,.csv' })
    if (!file) {
      api.print('✖ 已取消', { dim: true })
      return
    }
    lastOpened = file
    const lines = file.text.split('\n')
    api.print(`✔ 已打开 ${file.name}（${lines.length} 行，${file.file.size} 字节）`, { fg: '#00d7af', bold: true })
    api.print(lines.slice(0, 5).join('\n') + (lines.length > 5 ? '\n…' : ''), { dim: true })
    return
  }

  // api.saveFile — 保存文本到本地文件（原生保存对话框，取消返回 null）
  if (cmd === 'save') {
    const content = lastOpened?.text ?? `VsemStroka save demo\n${new Date().toISOString()}\n`
    const saved = await api.saveFile(content, { name: lastOpened?.name ?? 'vsemstroka-demo.txt' })
    if (!saved) {
      api.print('✖ 已取消', { dim: true })
      return
    }
    api.print(`✔ 已保存 ${saved.name}`, { fg: '#00d7af', bold: true })
    return
  }

  // api.clear — 清空输出（↑↓ 历史不受影响）
  if (cmd === 'clear') {
    api.clear()
    return
  }

  if (cmd === 'help') {
    api.print([
      '命令列表:',
      '  print        输出带样式的文本',
      '  render       渲染 <Box>/<Text> 组件树',
      '  select       单选 prompt',
      '  confirm      确认 prompt',
      '  multiSelect  多选 prompt',
      '  input        文本输入 prompt',
      '  password     掩码输入 prompt',
      '  autocomplete 自动补全输入（远程搜索）',
      '  cascader     级联选择 prompt',
      '  rate         评分 prompt',
      '  slider       滑块 prompt（单值/离散/范围）',
      '  open         打开本地文本文件',
      '  save         保存文本到本地文件',
      '  clear        清空输出（历史保留）',
      '  exit         退出',
    ].join('\n'))
    return
  }

  if (cmd === 'exit') {
    api.print('再见！')
    return
  }

  api.print(`未知命令: ${cmd}（输入 help 查看可用命令）`)
}

// onCompletion: args 是已输入的词数组，prefix 是正在输入的词；返回下一词建议
function onCompletion(args: string[], prefix: string): string[] {
  if (args.length === 0) {
    const commands = ['help', 'print', 'render', 'select', 'confirm', 'multiSelect', 'input', 'password', 'autocomplete', 'cascader', 'rate', 'slider', 'open', 'save', 'clear', 'exit']
    return commands.filter((c) => c.startsWith(prefix))
  }
  return []
}
</script>

<template>
  <VsemStrokaTerminal
    history-key="vsemstroka:preview:history"
    :welcome="welcome"
    background="#101828"
    color="#e2e8f0"
    input-mode="bottom"
    @command="onCommand"
    @completion="onCompletion"
  />
</template>
