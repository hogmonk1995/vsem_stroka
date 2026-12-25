/**
 * All user-facing UI strings of the framework, in one place.
 *
 * Only Chinese is shipped. To adapt the terminal to another language, edit the
 * strings here (or in the demo/built-in commands below) — no runtime locale
 * machinery is provided on purpose.
 */

/** Framework-level chrome: welcome header, cancel/error lines, placeholders. */
export const UI_MESSAGES = {
  welcomeTitle: 'VsemStroka — 浏览器命令行 UI',
  welcomeHint: 'Tab 提词 · → 采纳建议 · ↑↓ 历史 · 双 Tab 展开候选',
  welcomeHelp: '输入 help 查看可用命令',
  welcomeFallback: 'VsemStroka — 浏览器命令行 UI\n输入 help 查看可用命令',
  cancelled: '已取消',
  commandError: '命令执行出错',
  goodbye: '再见！',
  cancelledEcho: 'Cancelled',
  placeholder: '请选择',
  loading: '加载中…',
  ghostHint: '（Tab 采纳，→ 补全）',
  requiredRate: '请先评分',
  requiredSlider: '请先调整滑块',
  typedDraft: '输入',
  sliderHint: '←→/↑↓（步进 {step}，Shift ×10）{range}· 点击轨道 · Home/End 边界 · Enter 确认',
  sliderRangeHint: '· Tab 切换端点 ',
  sliderLeftHandle: '【左端点】',
  sliderRightHandle: '【右端点】',
  sliderSwap: 'Tab 切换',
  sliderHandlesHint: '，Tab 切换端点',
} as const

/** Built-in todo demo commands (createTodoCommands + BUILTIN_COMMANDS details). */
export const DEMO_MESSAGES = {
  commands: {
    add: '新建任务',
    list: '列出任务',
    done: '完成任务',
    delete: '删除任务',
    tags: '多选标签演示',
    input: '输入校验演示',
    pick: '单选演示',
    clear: '清空任务',
    help: '显示帮助',
    exit: '退出应用',
  },
  emptyTodos: '(暂无任务，输入 add <内容> 新建)',
  added: '✔ 已添加 [{id}] {text}',
  todoNotFound: '未找到任务: {arg}',
  donePrompt: '选择要完成的任务',
  doneConfirm: '确认完成「{text}」？',
  doneEcho: '✔ 已完成 [{id}] {text}',
  deletePrompt: '选择要删除的任务',
  deleteConfirm: '确认删除？',
  deletedEcho: '✔ 已删除 {text}',
  tagsLabel: '✔ 标签: {tags}',
  none: '(无)',
  pickPrompt: '选择水果',
  pickedEcho: '✔ 选择: {value}',
  inputPrompt: '请输入小写字母',
  inputValidate: '仅允许小写字母',
  inputEcho: '✔ 输入: {value}',
  clearConfirm: '清空全部 {count} 项任务？',
  clearedEcho: '✔ 已清空',
  unknownCommand: '未知命令: {cmd}（输入 help 查看可用命令）',
  todoContentPrompt: '任务内容',
} as const

/** Shared rate/slider prompt labels. */
export const PROMPT_MESSAGES = {
  rateStepHint: (step: string): string => `←→/↑↓ 步进 ${step}`,
} as const
