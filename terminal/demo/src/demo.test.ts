import { parseKeypress } from '@vsemstroka/core'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createDemo } from './app.js'

async function withDemo(fn: (demo: ReturnType<typeof createDemo>, feed: (line: string, ...prompts: string[]) => Promise<void>, writes: string[]) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'vsemstroka-demo-'))
  const historyFile = join(dir, 'history.jsonl')
  const writes: string[] = []
  const demo = createDemo({
    historyFile,
    columns: 60,
    rows: 24,
    attachStdin: false,
    stdout: { write: (s) => writes.push(s) },
  })
  await demo.history.load()
  demo.app.mount()
  demo.welcome()

  const feed = async (line: string, ...prompts: string[]): Promise<void> => {
    for (const seq of [...line, ...prompts]) {
      demo.app.bus.keypress(parseKeypress(seq)!)
    }
    const submitted = await demo.session.readline()
    expect(submitted).toBe(line)
    await demo.runCommand(submitted!)
  }

  try {
    await fn(demo, feed, writes)
  } finally {
    demo.dispose()
    await rm(dir, { recursive: true, force: true })
  }
}

describe('demo integration', () => {
  it('runs readline + tab completion + Vue bordered list + prompt components + history persistence', async () => {
    await withDemo(async (demo, feed, writes) => {
      await feed('add 购物', '\r')
      expect(demo.todos).toHaveLength(1)
      expect(demo.app.coordinator.snapshot()).toContain('✔ 已添加 [1] 购物')

      await feed('add 工作', '\r')
      await feed('list', '\r')
      const snapshot = demo.app.coordinator.snapshot()
      expect(snapshot).toContain('╭')
      expect(snapshot).toContain('[1] 购物')
      expect(snapshot).toContain('[2] 工作')

      // done uses Select + Confirm
      await feed('done', '\r', '\r', 'y')
      expect(demo.todos[0]?.done).toBe(true)
      expect(demo.app.coordinator.snapshot()).toContain('✔ 已完成 [1] 购物')

      // cancellation via Esc
      await feed('delete', '\r', '\x1b')
      expect(demo.todos).toHaveLength(2)
      expect(demo.app.coordinator.snapshot()).toContain('已取消 (esc)')

      // tags uses MultiSelect
      await feed('tags', '\r', ' ', '\x1b[B', ' ', '\r')
      expect(demo.app.coordinator.snapshot()).toContain('✔ 标签: 工作, 购物')

      // pick uses Select with search
      await feed('pick', '\r', '香', '\r')
      expect(demo.app.coordinator.snapshot()).toContain('✔ 选择: 香蕉')

      // input uses validation
      await feed('input', '\r', '1', '\r', '\x15', 'o', 'k', '\r')
      expect(demo.app.coordinator.snapshot()).toContain('✔ 输入: ok')

      // history persisted to JSONL
      await demo.history.save()
      const content = await readFile(demo.history.file!, 'utf8')
      expect(content).toContain('"add 购物"')
      expect(content).toContain('"tags"')
    })
  })

  it('completes commands with Tab and accepts ghost suggestions', async () => {
    await withDemo(async (demo, _feed) => {
      for (const seq of ['l', 'i', 's', '\t', '\r']) {
        demo.app.bus.keypress(parseKeypress(seq)!)
      }
      expect(await demo.session.readline()).toBe('list')
    })
  })
})
