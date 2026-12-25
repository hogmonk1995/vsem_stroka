import type { KeypressEvent, KeyModifiers } from '@vsemstroka/core'

const NO_MODIFIERS: KeyModifiers = { ctrl: false, alt: false, shift: false, meta: false }

const SPECIAL_KEYS: Record<string, string> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Home: 'home',
  End: 'end',
  Delete: 'delete',
  Backspace: 'backspace',
  Tab: 'tab',
  Enter: 'enter',
  Escape: 'esc',
  Insert: 'insert',
  PageUp: 'pageup',
  PageDown: 'pagedown',
}

const IGNORED_KEYS = new Set([
  'Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock',
  'ContextMenu', 'Pause', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8',
  'F9', 'F10', 'F11', 'F12', 'OS',
])

export function textToKeypresses(text: string): KeypressEvent[] {
  return [...text].map((char) => ({
    key: char.toLowerCase(),
    char,
    sequence: char,
    modifiers: { ...NO_MODIFIERS },
  }))
}

/** Convert a browser KeyboardEvent into the same KeypressEvent shape as core's stdin parser. */
export function keyboardEventToKeypress(event: KeyboardEvent): KeypressEvent | null {
  if (IGNORED_KEYS.has(event.key)) return null
  const modifiers: KeyModifiers = {
    ctrl: event.ctrlKey,
    alt: event.altKey,
    shift: event.shiftKey,
    meta: event.metaKey,
  }
  const special = SPECIAL_KEYS[event.key]
  if (special) {
    return { key: special, sequence: event.key, modifiers }
  }
  if (event.key === ' ') {
    return { key: 'space', char: ' ', sequence: ' ', modifiers }
  }
  if ([...event.key].length === 1 && !modifiers.meta && !modifiers.ctrl && !modifiers.alt) {
    return {
      key: event.key.toLowerCase(),
      char: event.key,
      sequence: event.key,
      modifiers,
    }
  }
  if ([...event.key].length === 1 && (modifiers.ctrl || modifiers.alt)) {
    const char = event.key.toLowerCase()
    return { key: char, char, sequence: event.key, modifiers }
  }
  return null
}
