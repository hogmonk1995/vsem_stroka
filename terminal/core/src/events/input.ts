import { EventBus } from './bus.js'
import { KeyParser, type KeypressEvent } from './parser.js'

export interface InputAttachment {
  parser: KeyParser
  dispose(): void
}

export interface TerminalSize {
  columns: number
  rows: number
}

export function terminalSize(stdout: NodeJS.WriteStream = process.stdout): TerminalSize {
  return {
    columns: stdout.columns || 80,
    rows: stdout.rows || 24,
  }
}

/** Attach raw-mode stdin and stdout resize events to an EventBus. */
export function attachInput(
  bus: EventBus,
  options: {
    stdin?: NodeJS.ReadStream
    stdout?: NodeJS.WriteStream
    onKeypress?: (event: KeypressEvent) => void
    onResize?: (size: TerminalSize) => void
  } = {},
): InputAttachment {
  const stdin = options.stdin ?? process.stdin
  const stdout = options.stdout ?? process.stdout
  const emitKey = (event: KeypressEvent): void => {
    options.onKeypress?.(event)
    bus.keypress(event)
  }
  const parser = new KeyParser(40, emitKey)
  const wasRaw = Boolean(stdin.isRaw)

  if (stdin.isTTY && typeof stdin.setRawMode === 'function') {
    stdin.setRawMode(true)
  }
  stdin.resume()

  const onData = (chunk: Buffer | string): void => {
    for (const event of [...parser.feed(chunk), ...parser.drainEvents()]) emitKey(event)
  }
  const onResize = (): void => {
    const size = terminalSize(stdout)
    options.onResize?.(size)
    bus.emit({ type: 'resize', columns: size.columns, rows: size.rows })
  }
  const onEnd = (): void => {
    bus.emit({ type: 'custom', name: 'stdin-end' })
  }

  stdin.on('data', onData)
  stdin.on('end', onEnd)
  stdout.on('resize', onResize)

  return {
    parser,
    dispose(): void {
      stdin.off('data', onData)
      stdin.off('end', onEnd)
      stdout.off('resize', onResize)
      parser.dispose()
      if (stdin.isTTY && typeof stdin.setRawMode === 'function' && !wasRaw) {
        stdin.setRawMode(false)
      }
      if (stdin.isTTY) stdin.pause()
    },
  }
}
