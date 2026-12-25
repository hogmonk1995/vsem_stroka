import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { History } from './History.js'

describe('History', () => {
  it('deduplicates, caps size and navigates up/down with draft preservation', () => {
    const history = new History({ limit: 3 })
    history.add('one')
    history.add('two')
    history.add('one')
    history.add('three')
    expect(history.all()).toEqual(['two', 'one', 'three'])
    expect(history.previous()).toBe('three')
    expect(history.previous()).toBe('one')
    expect(history.previous()).toBe('two')
    expect(history.next()).toBe('one')
    expect(history.next()).toBe('three')
    expect(history.next()).toBe('')
  })

  it('persists to JSONL and reloads', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'vsemstroka-hist-'))
    const file = join(dir, 'history.jsonl')
    try {
      const a = new History({ file })
      await a.load()
      a.add('中文命令')
      a.add('list')
      await a.save()
      const raw = await readFile(file, 'utf8')
      expect(raw.trim().split('\n')).toEqual(['"中文命令"', '"list"'])
      const b = new History({ file })
      await b.load()
      expect(b.all()).toEqual(['中文命令', 'list'])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
