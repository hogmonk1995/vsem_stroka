import {
  Box,
  Text,
  createTuiApp,
  createTuiRenderer,
  type TuiApp,
} from '@vsemstroka/core'
import {
  isPromptCancelled,
  promptConfirm,
  promptInput,
  promptMultiSelect,
  promptSelect,
} from '@vsemstroka/components'
import {
  CompletionRegistry,
  History,
  ReadlineSession,
  createCommandSource,
  createHotwordSource,
} from '@vsemstroka/readline'
import { h, type VNode } from '@vue/runtime-core'
import { homedir } from 'node:os'
import { join } from 'node:path'

export interface Todo {
  id: number
  text: string
  done: boolean
}

export interface DemoOptions {
  stdout?: NodeJS.WriteStream
  stdin?: NodeJS.ReadStream
  historyFile?: string
  columns?: number
  rows?: number
  attachStdin?: boolean
}

export interface DemoHandle {
  app: TuiApp
  session: ReadlineSession
  history: History
  completion: CompletionRegistry
  todos: Todo[]
  welcome(): void
  renderTodos(): void
  runCommand(input: string): Promise<boolean>
  dispose(): void
}

const COMMANDS = [
  { name: 'add', detail: '新建任务' },
  { name: 'list', detail: '列出任务' },
  { name: 'done', detail: '完成任务' },
  { name: 'delete', detail: '删除任务' },
  { name: 'tags', detail: '多选标签演示' },
  { name: 'input', detail: '输入校验演示' },
  { name: 'pick', detail: '单选演示' },
  { name: 'clear', detail: '清空任务' },
  { name: 'help', detail: '显示帮助' },
  { name: 'exit', detail: '退出应用' },
]

export function createDemo(options: DemoOptions = {}): DemoHandle {
  const historyFile = options.historyFile ?? join(homedir(), '.vsemstroka', 'demo-history.jsonl')
  const history = new History({ file: historyFile, limit: 200 })
  const completion = new CompletionRegistry()
  completion.register(createCommandSource(COMMANDS, 50))
  completion.register(createHotwordSource('hotwords', ['购物', '工作', '学习', '整理'], 100))
  completion.register({
    name: 'todos',
    priority: 80,
    suggest: () => todos.map((todo) => ({ label: todo.text, detail: todo.done ? '已完成' : '待办' })),
  })

  const app = createTuiApp({
    stdout: options.stdout,
    stdin: options.stdin,
    columns: options.columns,
    rows: options.rows,
    attachStdin: options.attachStdin,
  })
  const session = new ReadlineSession(app.coordinator, app.bus, {
    prompt: '❯ ',
    history,
    completion,
    theme: {
      promptStyle: { fg: '#00d7af', bold: true },
      ghostStyle: { dim: true, fg: 245 },
      hintStyle: { dim: true },
    },
  })
  const todos: Todo[] = []
  let nextId = 1

  const printVueBlock = (vnode: VNode): void => {
    const renderer = createTuiRenderer({
      onFrame: (lines) => app.coordinator.setActiveBlock(lines),
      getColumns: () => app.coordinator.columns,
    })
    renderer.mount({ render: () => vnode })
    renderer.flushSync()
    app.coordinator.commitActiveBlock()
    renderer.unmount()
  }

  const renderTodos = (): void => {
    if (todos.length === 0) {
      app.coordinator.appendText('(暂无任务，输入 add <内容> 新建)')
      return
    }
    const lines: VNode[] = todos.map((todo) =>
      h(Text, todo.done ? { dim: true } : {}, () =>
        `${todo.done ? '✔' : '○'} [${todo.id}] ${todo.text}`))
    printVueBlock(h(Box, { border: 'round', padding: 1 }, { default: () => lines }))
  }

  const welcome = (): void => {
    printVueBlock(h(Box, { border: 'round', padding: 1 }, {
      default: () => [
        h(Text, { fg: '#00d7af', bold: true }, () => 'VsemStroka Demo — Todo & 命令交互'),
        h(Text, () => 'Tab 提词 · → 采纳建议 · ↑↓ 历史 · 双 Tab 展开候选'),
        h(Text, () => '命令: add / list / done / delete / tags / input / pick / clear / help / exit'),
      ],
    }))
  }

  const promptOptions = { bus: app.bus, coordinator: app.coordinator }

  const runCommand = async (input: string): Promise<boolean> => {
    const line = input.trim()
    if (!line) return false
    const [cmd = '', ...rest] = line.split(/\s+/)
    const arg = rest.join(' ')
    try {
      switch (cmd) {
        case 'help':
          app.coordinator.appendText(
            COMMANDS.map((c) => `  ${c.name.padEnd(8)} ${c.detail}`).join('\n'),
          )
          break
        case 'add': {
          const text = arg || await promptInput('任务内容', { ...promptOptions, required: true })
          todos.push({ id: nextId++, text, done: false })
          app.coordinator.appendText(`✔ 已添加 [${nextId - 1}] ${text}`)
          break
        }
        case 'list':
          renderTodos()
          break
        case 'done': {
          let target = arg ? todos.find((t) => t.text === arg || String(t.id) === arg) : undefined
          if (!target && arg) {
            app.coordinator.appendText(`未找到任务: ${arg}`)
            break
          }
          if (!target) {
            const value = await promptSelect(
              '选择要完成的任务',
              todos.map((t) => ({ label: `[${t.id}] ${t.text}`, value: String(t.id) })),
              promptOptions,
            )
            target = todos.find((t) => String(t.id) === value)
          }
          if (target) {
            const ok = await promptConfirm(`确认完成「${target.text}」？`, { ...promptOptions, defaultValue: true })
            if (ok) {
              target.done = true
              app.coordinator.appendText(`✔ 已完成 [${target.id}] ${target.text}`)
            }
          }
          break
        }
        case 'delete': {
          const value = await promptSelect(
            '选择要删除的任务',
            todos.map((t) => ({ label: `[${t.id}] ${t.text}`, value: String(t.id) })),
            promptOptions,
          )
          const ok = await promptConfirm('确认删除？', { ...promptOptions, defaultValue: false })
          if (ok) {
            const index = todos.findIndex((t) => String(t.id) === value)
            if (index >= 0) {
              const [removed] = todos.splice(index, 1)
              app.coordinator.appendText(`✔ 已删除 ${removed?.text ?? ''}`)
            }
          }
          break
        }
        case 'tags': {
          const tags = await promptMultiSelect('选择标签', ['工作', '购物', '学习', '紧急'], promptOptions)
          app.coordinator.appendText(`✔ 标签: ${tags.length ? tags.join(', ') : '(无)'}`)
          break
        }
        case 'input': {
          const value = await promptInput('请输入小写字母', {
            ...promptOptions,
            validate: (v) => (/^[a-z]+$/.test(v) ? true : '仅允许小写字母'),
          })
          app.coordinator.appendText(`✔ 输入: ${value}`)
          break
        }
        case 'pick': {
          const value = await promptSelect('选择水果', ['苹果', '香蕉', '橘子'], promptOptions)
          app.coordinator.appendText(`✔ 选择: ${value}`)
          break
        }
        case 'clear': {
          const ok = await promptConfirm(`清空全部 ${todos.length} 项任务？`, {
            ...promptOptions,
            defaultValue: false,
          })
          if (ok) {
            todos.length = 0
            app.coordinator.appendText('✔ 已清空')
          }
          break
        }
        case 'exit':
          return true
        default:
          app.coordinator.appendText(`未知命令: ${cmd}（输入 help 查看可用命令）`)
      }
    } catch (error) {
      if (isPromptCancelled(error)) {
        app.coordinator.appendText(`✖ 已取消 (${error.reason})`, { dim: true })
        app.coordinator.setCursorVisible(true)
      } else {
        throw error
      }
    }
    return false
  }

  return {
    app,
    session,
    history,
    completion,
    todos,
    welcome,
    renderTodos,
    runCommand,
    dispose: () => app.unmount(),
  }
}

/** Interactive entry point: readline main loop driving commands and prompts. */
export async function startDemo(options: DemoOptions = {}): Promise<DemoHandle> {
  const demo = createDemo(options)
  await demo.history.load()
  demo.app.mount()
  demo.welcome()
  demo.app.coordinator.setCursorVisible(true)

  while (true) {
    const line = await demo.session.readline()
    if (line === null) continue
    if (await demo.runCommand(line)) break
  }
  await demo.history.save()
  demo.app.coordinator.appendText('再见！')
  demo.dispose()
  return demo
}
