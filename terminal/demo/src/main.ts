import { startDemo } from './app.js'

if (!process.stdin.isTTY) {
  console.error('VsemStroka Demo 需要交互式终端（TTY）运行。')
  process.exitCode = 1
} else {
  startDemo().catch((error) => {
    process.stderr.write(`\nDemo error: ${String(error)}\n`)
    process.exitCode = 1
  })
}
