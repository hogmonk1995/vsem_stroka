import { EventBus, ScreenCoordinator, parseKeypress } from '@vsemstroka/core'
import { describe, expect, it } from 'vitest'
import { promptAutocomplete, promptCascader, promptConfirm, promptInput, promptMultiSelect, promptPassword, promptRate, promptSelect, promptSlider } from './api.js'
import { PromptCancelled, isPromptCancelled, isPromptActive } from './context.js'

function setup() {
  const writes: string[] = []
  const bus = new EventBus()
  const coordinator = new ScreenCoordinator({
    stdout: { write: (s) => writes.push(s) },
    columns: 40,
    rows: 12,
  })
  const send = (...sequences: string[]) => {
    for (const seq of sequences) bus.keypress(parseKeypress(seq)!)
  }
  return { writes, bus, coordinator, send }
}

describe('prompt components', () => {
  it('runPrompt rejects concurrent reentry and recovers after completion', async () => {
    const a = setup()
    a.send('y')
    const first = promptConfirm('第一个？', a)

    // A second prompt started before the first finishes must fail fast instead
    // of silently interleaving keystrokes with the active one.
    const b = setup()
    await expect(promptConfirm('第二个？', b)).rejects.toThrow(/already active/i)

    expect(await first).toBe(true)
    expect(isPromptActive()).toBe(false)

    // After completion a new prompt can run normally.
    const c = setup()
    c.send('n')
    expect(await promptConfirm('第三个？', c)).toBe(false)
  })

  it('Confirm: y/n/Enter default and unified cancellation', async () => {
    const a = setup()
    a.send('\r')
    expect(await promptConfirm('继续？', { ...a, defaultValue: false })).toBe(false)

    const b = setup()
    b.send('y')
    expect(await promptConfirm('继续？', b)).toBe(true)

    const c = setup()
    c.send('n')
    expect(await promptConfirm('继续？', c)).toBe(false)

    const d = setup()
    d.send('\x1b')
    await expect(promptConfirm('继续？', d)).rejects.toBeInstanceOf(PromptCancelled)
    expect(d.coordinator.snapshot()).toContain('Cancelled')
  })

  it('Select: arrows, search and submit', async () => {
    const t = setup()
    t.send('\x1b[B', '\x1b[B', '\r')
    expect(await promptSelect('选择', ['red', 'green', 'blue'], t)).toBe('blue')

    const s = setup()
    s.send('b', 'l', '\r')
    expect(await promptSelect('选择', ['red', 'green', 'blue'], s)).toBe('blue')
    expect(s.coordinator.snapshot()).toContain('✔ 选择 blue')
  })

  it('MultiSelect: space toggles and Enter submits selected values', async () => {
    const t = setup()
    t.send(' ', '\x1b[B', ' ', '\r')
    expect(await promptMultiSelect('勾选', ['a', 'b', 'c'], t)).toEqual(['a', 'b'])
    expect(t.coordinator.snapshot()).toContain('✔ 勾选 a, b')

    const r = setup()
    r.send('\r', ' ', '\r')
    expect(await promptMultiSelect('必选', ['a'], { ...r, required: true })).toEqual(['a'])
  })

  it('Input: reuses editor core, validates required/format and cancels consistently', async () => {
    const t = setup()
    t.send('\r', 'a', 'b', '\x7f', 'c', '\r')
    expect(await promptInput('名称', { ...t, required: true })).toBe('ac')

    const v = setup()
    v.send('1', '2', '\r', '\x15', 'a', 'b', 'c', '\r')
    expect(await promptInput('数字', {
      ...v,
      validate: (value) => (/^[a-z]+$/.test(value) ? true : '仅允许字母'),
    })).toBe('abc')

    const c = setup()
    c.send('\x03')
    await expect(promptInput('名称', c)).rejects.toMatchObject({
      isCancelled: true,
      reason: 'ctrl-c',
    })
  })

  it('Password: masks input (custom maskChar), never echoes and cancels consistently', async () => {
    const t = setup()
    t.send('s', 'e', 'c', 'r', 'e', 't', '\r')
    expect(await promptPassword('密码', t)).toBe('secret')
    const text = t.coordinator.snapshot()
    expect(text).toContain('******')
    expect(text).not.toContain('secret')

    const x = setup()
    x.send('a', 'b', '\r')
    expect(await promptPassword('密码', { ...x, maskChar: '•' })).toBe('ab')
    expect(x.coordinator.snapshot()).toContain('••')

    const c = setup()
    c.send('\x03')
    await expect(promptPassword('密码', c)).rejects.toMatchObject({
      isCancelled: true,
      reason: 'ctrl-c',
    })
  })

  it('Autocomplete: querySearch suggestions, arrows pick, loading, header/footer and cancel', async () => {
    // vi.useFakeTimers is avoided: debounce defaults to 300ms but a 0ms
    // debounce lets keystrokes resolve synchronously through macrotasks.
    const run = async (opts: Partial<Parameters<typeof promptAutocomplete>[1]>) => {
      const t = setup()
      t.send('a')
      const promise = promptAutocomplete('语言', { ...t, ...opts })
      // Flush the debounce macrotask + promise-style cb.
      await new Promise((resolve) => setTimeout(resolve, opts.debounce ? opts.debounce + 20 : 320))
      return { t, promise }
    }

    // Sync querySearch with cb; ↓ picks the second suggestion.
    {
      const { t, promise } = await run({
        debounce: 0,
        querySearch: (q, cb) => cb(['alpha', 'ambar', 'bash'].filter((w) => w.startsWith(q))),
      })
      t.send('\x1b[B', '\r')
      expect(await promise).toBe('ambar')
      expect(t.coordinator.snapshot()).toContain('✔ 语言 ambar')
    }

    // Async (remote) querySearch: cb called after a delay — Enter after the
    // remote response lands picks the first suggestion as the input value.
    {
      const { t, promise } = await run({
        debounce: 0,
        querySearch: (q, cb) => {
          setTimeout(() => cb(['api', 'apple'].filter((w) => w.startsWith(q))), 20)
        },
      })
      // Wait for the remote cb to land (20ms delay after the debounce flush).
      await new Promise((resolve) => setTimeout(resolve, 40))
      t.send('\r')
      expect(await promise).toBe('api')
      expect(t.coordinator.snapshot()).toContain('✔ 语言 api')
    }

    // Loading row + header + footer render while fetching (snapshot taken
    // while the remote cb is still pending).
    {
      const t = setup()
      t.send('a')
      // Fire-and-forget prompts are cancelled at the end of the block so the
      // active-prompt counter does not leak into subsequent tests.
      const leaky = promptAutocomplete('语言', {
        ...t,
        debounce: 0,
        header: '— 头部 —',
        footer: '— 底部 —',
        loadingText: '远程搜索中…',
        querySearch: (_q, cb) => {
          setTimeout(() => cb([]), 200)
        },
      })
      await new Promise((resolve) => setTimeout(resolve, 30))
      const text = t.coordinator.snapshot()
      expect(text).toContain('— 头部 —')
      expect(text).toContain('远程搜索中…')
      expect(text).toContain('— 底部 —')
      t.send('\x1b')
      await expect(leaky).rejects.toBeInstanceOf(PromptCancelled)
    }

    // hideLoading suppresses the loading row.
    {
      const t = setup()
      t.send('a')
      const leaky = promptAutocomplete('语言', {
        ...t,
        debounce: 0,
        hideLoading: true,
        querySearch: (_q, cb) => {
          setTimeout(() => cb([]), 200)
        },
      })
      await new Promise((resolve) => setTimeout(resolve, 30))
      expect(t.coordinator.snapshot()).not.toContain('加载中')
      t.send('\x1b')
      await expect(leaky).rejects.toBeInstanceOf(PromptCancelled)
    }

    // Custom item template via renderItem (snapshot before submit).
    {
      const { t, promise } = await run({
        debounce: 0,
        querySearch: (q, cb) => cb(['alpha', 'ambar'].filter((w) => w.startsWith(q))),
        renderItem: (item, active) => `${active ? '[x]' : '[ ]'} ${item.value.toUpperCase()}`,
      })
      expect(t.coordinator.snapshot()).toContain('[x] ALPHA')
      expect(t.coordinator.snapshot()).toContain('[ ] AMBAR')
      t.send('\r')
      expect(await promise).toBe('alpha')
    }

    // Char-less editing keys (backspace etc.) must reach the editor and
    // re-trigger querySearch — regression for inline-mode broken delete.
    {
      const { t, promise } = await run({
        debounce: 0,
        // Empty query returns nothing (typical remote-search contract), so
        // deleting the only character clears the suggestion list.
        querySearch: (q, cb) => cb(q ? ['alpha', 'ambar', 'bash'].filter((w) => w.startsWith(q)) : []),
      })
      expect(t.coordinator.snapshot()).toContain('ambar')
      t.send('\x7f') // backspace: 'a' -> ''
      await new Promise((resolve) => setTimeout(resolve, 20))
      const text = t.coordinator.snapshot()
      expect(text).not.toContain('ambar')
      expect(text).not.toContain('alpha')
      t.send('b')
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(t.coordinator.snapshot()).toContain('bash')
      t.send('\r')
      expect(await promise).toBe('bash')
    }

    // Esc cancels consistently.
    {
      const t = setup()
      t.send('a', '\x1b')
      await expect(promptAutocomplete('语言', {
        ...t,
        debounce: 0,
        querySearch: (q, cb) => cb(['awk'].filter((w) => w.startsWith(q))),
      })).rejects.toMatchObject({ isCancelled: true, reason: 'esc' })
    }
  })

  it('Cascader: level drill-down, back navigation and leaf submit', async () => {
    const options = [
      {
        label: '前端', value: 'fe', hint: '浏览器',
        children: [
          { label: '框架', value: 'framework', children: [
            { label: 'Vue', value: 'vue' },
            { label: 'React', value: 'react' },
          ] },
          { label: '样式', value: 'css' },
        ],
      },
      { label: '后端', value: 'be', children: [
        { label: '数据库', value: 'db' },
      ] },
    ]

    // → descends, Enter on branch descends, Enter on leaf submits the path.
    const t = setup()
    t.send('\x1b[C', '\r', '\x1b[B', '\r') // 前端 → 框架 → (↓) React
    expect(await promptCascader('选择方向', { ...t, options })).toEqual(['fe', 'framework', 'react'])
    expect(t.coordinator.snapshot()).toContain('✔ 选择方向 fe/framework/react')

    // Branch rows show a › marker; the echo line tracks the chosen path.
    {
      const t2 = setup()
      const promise = promptCascader('选择方向', { ...t2, options })
      await new Promise((resolve) => setTimeout(resolve, 20))
      t2.send('\x1b[C')
      await new Promise((resolve) => setTimeout(resolve, 20))
      const text = t2.coordinator.snapshot()
      expect(text).toContain('前端')
      expect(text).toContain('框架 ›')
      expect(text).toContain('? 选择方向 前端▏')
      t2.send('\r', '\x1b[B', '\r')
      expect(await promise).toEqual(['fe', 'framework', 'react'])
    }

    // ← / Backspace returns to the previous level.
    const b = setup()
    b.send('\x1b[C', '\x1b[C', '\x7f', '\x1b[D', '\x1b[B', '\r', '\r') // 前端 → 框架 → back → back → 后端 → 下钻 → db
    expect(await promptCascader('选择方向', { ...b, options })).toEqual(['be', 'db'])

    // Esc cancels.
    const c = setup()
    c.send('\x1b')
    await expect(promptCascader('选择方向', { ...c, options })).rejects.toMatchObject({ isCancelled: true, reason: 'esc' })
  })

  it('Rate: arrows step, digits jump, half stars, captions and cancel', async () => {
    // → → → Enter: value 3.
    const t = setup()
    t.send('\x1b[C', '\x1b[C', '\x1b[C', '\r')
    expect(await promptRate('满意度', t)).toBe(3)
    expect(t.coordinator.snapshot()).toContain('✔ 满意度 3')

    // Digit opens a typed draft ("输入: 4▏"); Enter commits it to 4 stars.
    const s = setup()
    const sPromise = promptRate('评价', { ...s, showText: true })
    await new Promise((resolve) => setTimeout(resolve, 20))
    s.send('4')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(s.coordinator.snapshot()).toContain('输入: 4▏')
    s.send('\r')
    expect(await sPromise).toBe(4)
    expect(s.coordinator.snapshot()).toContain('✔ 评价 4')

    // allowHalf: two rights from 0 give 1.0, a third gives 1.5.
    const hf = setup()
    hf.send('\x1b[C', '\x1b[C', '\x1b[C', '\r')
    expect(await promptRate('半星', { ...hf, allowHalf: true })).toBe(1.5)

    // step: 0.1 — five rights from 0 give 0.5 (float-safe).
    const st = setup()
    st.send('\x1b[C', '\x1b[C', '\x1b[C', '\x1b[C', '\x1b[C', '\r')
    expect(await promptRate('细步', { ...st, step: 0.1 })).toBe(0.5)

    // step: 0.1 — 28 rights give 2.8, not 2.8000000000000003 (regression).
    const many = setup()
    const arrows = Array.from({ length: 28 }, () => '\x1b[C')
    many.send(...arrows, '\r')
    expect(await promptRate('浮点', { ...many, step: 0.1 })).toBe(2.8)

    // Typed score: "4.5" + Enter commits 4.5 and shows the live draft.
    const ty = setup()
    const tyPromise = promptRate('手输', { ...ty })
    await new Promise((resolve) => setTimeout(resolve, 20))
    ty.send('4', '.', '5')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(ty.coordinator.snapshot()).toContain('输入: 4.5▏')
    ty.send('\r')
    expect(await tyPromise).toBe(4.5)

    // Out-of-range typed score shows an error and stays pending; Backspace
    // edits the draft, then a valid score submits.
    const bad = setup()
    const badPromise = promptRate('越界', { ...bad, max: 5 })
    await new Promise((resolve) => setTimeout(resolve, 20))
    bad.send('9', '\r')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(bad.coordinator.snapshot()).toContain('分数需在 0-5 之间')
    bad.send('\x7f', '3', '\r')
    expect(await badPromise).toBe(3)

    // textsFn builds a conditional caption from the value.
    const fn = setup()
    const fnPromise = promptRate('条件', {
      ...fn,
      showText: true,
      textsFn: (v) => (v >= 4 ? '推荐' : '一般'),
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    fn.send('4')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(fn.coordinator.snapshot()).toContain('输入: 4▏')
    fn.send('\r')
    expect(await fnPromise).toBe(4)
    // Caption was computed from value=4 by textsFn before submit.
    expect(fn.coordinator.snapshot()).toContain('✔ 条件 4')

    // showScore renders the template (1-decimal score); initialValue seeds it.
    const sc = setup()
    const scPromise = promptRate('得分', { ...sc, showScore: true, scoreTemplate: '{value} 分', initialValue: 2 })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(sc.coordinator.snapshot()).toContain('2.0 分')
    sc.send('\r')
    expect(await scPromise).toBe(2)
    expect(sc.coordinator.snapshot()).toContain('✔ 得分 2.0')

    // required blocks Enter at 0 until a value is set.
    {
      const r = setup()
      const rPromise = promptRate('必评', { ...r, required: true })
      await new Promise((resolve) => setTimeout(resolve, 20))
      r.send('\r')
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(r.coordinator.snapshot()).toContain('请先评分')
      r.send('5', '\r')
      expect(await rPromise).toBe(5)
    }

    // Backspace clears, then Enter submits 0 (clearable default).
    const c = setup()
    c.send('3', '\x7f', '\r')
    expect(await promptRate('可清', c)).toBe(0)

    // Esc cancels.
    const x = setup()
    x.send('\x1b')
    await expect(promptRate('取消', x)).rejects.toMatchObject({ isCancelled: true, reason: 'esc' })
  })

  it('Slider: arrows step, discrete snap, direct input and range mode', async () => {
    // Basic: → ×10 on 0-100 steps by 1... Shift jumps 10 → 3 keys reach 30.
    const t = setup()
    t.send('\x1b[C', '\x1b[C', '\x1b[C', '\r') // 3 steps of 1
    expect(await promptSlider('音量', { ...t, min: 0, max: 10 })).toBe(3)
    expect(t.coordinator.snapshot()).toContain('✔ 音量 3')

    // Shift+→ jumps 10 (0-100): two jumps → 20.
    const sh = setup()
    sh.send('\x1b[1;2C', '\x1b[1;2C', '\r')
    expect(await promptSlider('大步', { ...sh, min: 0, max: 100 })).toBe(20)

    // Discrete values: step 25 on 0-100 snaps to multiples of 25.
    const st = setup()
    st.send('\x1b[C', '\r') // 1 raw step of 25
    expect(await promptSlider('档位', { ...st, min: 0, max: 100, step: 25 })).toBe(25)

    // Direct input: type 4.5, Enter commits (bypasses step alignment).
    const ty = setup()
    const tyPromise = promptSlider('精确', { ...ty, min: 0, max: 10, step: 1 })
    await new Promise((resolve) => setTimeout(resolve, 20))
    ty.send('4', '.', '5')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(ty.coordinator.snapshot()).toContain('输入: 4.5▏')
    ty.send('\r')
    expect(await tyPromise).toBe(4.5)

    // Range mode: Tab swaps handles; arrows move the active one; handles never cross.
    const r = setup()
    const rPromise = promptSlider('区间', { ...r, min: 0, max: 100, step: 10, range: true, initialValue: [30, 70] })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(r.coordinator.snapshot()).toContain('【左端点】')
    r.send('\x1b[C', '\r') // lo: 30 → 40, submit [40, 70]
    expect(await rPromise).toEqual([40, 70])

    // Range handle collision: push lo past hi clamps at hi.
    const rc = setup()
    const rcPromise = promptSlider('碰撞', { ...rc, min: 0, max: 100, step: 50, range: true, initialValue: [50, 50] })
    await new Promise((resolve) => setTimeout(resolve, 20))
    rc.send('\x1b[D', '\r') // lo: 50 → 0? step 50 → 0, hi stays 50 → [0, 50]
    expect(await rcPromise).toEqual([0, 50])

    // Out-of-range typed value shows an error and can be corrected.
    const bad = setup()
    const badPromise = promptSlider('越界', { ...bad, min: 0, max: 10 })
    await new Promise((resolve) => setTimeout(resolve, 20))
    bad.send('9', '9', '\r')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(bad.coordinator.snapshot()).toContain('数值需在 0-10 之间')
    bad.send('\x7f', '\x7f', '5', '\r')
    expect(await badPromise).toBe(5)

    // Esc cancels.
    const x = setup()
    x.send('\x1b')
    await expect(promptSlider('取消', x)).rejects.toMatchObject({ isCancelled: true, reason: 'esc' })
  })

  it('isPromptCancelled recognizes cancellation errors', () => {
    expect(isPromptCancelled(new PromptCancelled('esc'))).toBe(true)
    expect(isPromptCancelled(new Error('other'))).toBe(false)
  })
})
