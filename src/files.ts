/**
 * Browser file open/save behind `api.openFile` / `api.saveFile`.
 *
 * Prefers the File System Access API (Chromium: real open/save dialogs with
 * write access) and falls back to a hidden `<input type="file">` plus an
 * anchor download, which work in every browser. Cancellation is a normal
 * outcome here — the functions resolve `null` instead of throwing
 * PromptCancelled, because a dismissed dialog is not an error.
 */

/** A text file chosen through `api.openFile`. */
export interface OpenedFile {
  /** File name including extension (e.g. `notes.txt`). */
  name: string
  /** File content decoded as UTF-8 text. */
  text: string
  /** The underlying File object (size, type, lastModified) for advanced use. */
  file: File
}

export interface OpenFileOptions {
  /**
   * Accepted file types, e.g. `.txt,.md` or `text/plain`. Passed to the
   * native picker filter / input `accept` attribute as-is.
   */
  accept?: string
}

export interface SaveFileOptions {
  /** Suggested file name. Default `untitled.txt`. */
  name?: string
  /** Accepted type for the save dialog, e.g. `.txt` or `text/plain`. */
  accept?: string
}

/** Minimal structural typing for the File System Access API (not in every TS lib). */
interface WritableLike {
  write(data: string | Blob | BufferSource): Promise<void>
  close(): Promise<void>
}
interface FileHandleLike {
  getFile(): Promise<File>
  createWritable(): Promise<WritableLike>
}
type PickerAccept = Record<string, string[]>
interface PickerGlobal {
  showOpenFilePicker?: (opts?: {
    multiple?: boolean
    types?: Array<{ description?: string; accept: PickerAccept }>
  }) => Promise<FileHandleLike[]>
  showSaveFilePicker?: (opts?: {
    suggestedName?: string
    types?: Array<{ description?: string; accept: PickerAccept }>
  }) => Promise<FileHandleLike>
}

const DEFAULT_SAVE_NAME = 'untitled.txt'

/** Common text extensions → MIME; unknown extensions stay text/plain. */
const EXT_MIME: Record<string, string> = {
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.json': 'application/json',
  '.csv': 'text/csv',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.ts': 'text/plain',
  '.html': 'text/html',
  '.css': 'text/css',
  '.xml': 'text/xml',
  '.yaml': 'text/yaml',
  '.yml': 'text/yaml',
}

/** Convert an `accept` string (`.txt,.md` or `text/plain`) into File System Access `types`. */
function acceptToTypes(accept?: string): Array<{ accept: PickerAccept }> | undefined {
  if (!accept) return undefined
  const mimes = new Map<string, string[]>()
  for (const part of accept.split(',')) {
    const token = part.trim()
    if (!token) continue
    if (token.includes('/')) {
      if (!mimes.has(token)) mimes.set(token, [])
      continue
    }
    const ext = token.startsWith('.') ? token.toLowerCase() : `.${token.toLowerCase()}`
    const mime = EXT_MIME[ext] ?? 'text/plain'
    const list = mimes.get(mime) ?? []
    list.push(ext)
    mimes.set(mime, list)
  }
  if (mimes.size === 0) return undefined
  return [{ accept: Object.fromEntries(mimes) }]
}

/** Only a user dismissal counts as cancellation; everything else falls back. */
function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

/** Fallback open: hidden `<input type="file">`. Cancel detection relies on the `cancel` event (Chrome 113+); older browsers leave the promise pending on dismiss. */
function openViaInput(opts: OpenFileOptions): Promise<OpenedFile | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    if (opts.accept) input.accept = opts.accept
    input.style.display = 'none'
    let settled = false
    const finish = (value: OpenedFile | null): void => {
      if (settled) return
      settled = true
      input.remove()
      resolve(value)
    }
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (!file) return finish(null)
      file.text()
        .then((text) => finish({ name: file.name, text, file }))
        .catch(() => finish(null))
    })
    input.addEventListener('cancel', () => finish(null))
    document.body.appendChild(input)
    input.click()
  })
}

/**
 * Open a local text file. Resolves `null` when the user cancels the dialog.
 */
export async function openTextFile(opts: OpenFileOptions = {}): Promise<OpenedFile | null> {
  const picker = (globalThis as PickerGlobal).showOpenFilePicker
  if (typeof picker === 'function') {
    try {
      const types = acceptToTypes(opts.accept)
      const [handle] = await picker({ multiple: false, ...(types ? { types } : {}) })
      if (!handle) return null
      const file = await handle.getFile()
      return { name: file.name, text: await file.text(), file }
    } catch (error) {
      if (isAbortError(error)) return null
      // NotAllowedError / SecurityError (e.g. no user activation): fall
      // through to the input fallback, which is gesture-friendlier.
    }
  }
  return openViaInput(opts)
}

/** Fallback save: Blob + anchor download. Cancellation cannot be detected. */
function saveViaDownload(text: string, name: string): void {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  // The download starts synchronously at click; free the blob URL afterwards.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Save text to a local file. Resolves the chosen file name, or `null` when
 * the user cancels the save dialog. With the download fallback (browsers
 * without the File System Access API) the save always "succeeds" — a
 * dismissed download cannot be detected.
 */
export async function saveTextFile(text: string, opts: SaveFileOptions = {}): Promise<{ name: string } | null> {
  const suggested = opts.name || DEFAULT_SAVE_NAME
  const picker = (globalThis as PickerGlobal).showSaveFilePicker
  if (typeof picker === 'function') {
    try {
      const types = acceptToTypes(opts.accept ?? `.${suggested.includes('.') ? suggested.split('.').pop()! : 'txt'}`)
      const handle = await picker({ suggestedName: suggested, ...(types ? { types } : {}) })
      const writable = await handle.createWritable()
      await writable.write(text)
      await writable.close()
      const file = await handle.getFile()
      return { name: file.name }
    } catch (error) {
      if (isAbortError(error)) return null
      // Fall through to the download fallback.
    }
  }
  saveViaDownload(text, suggested)
  return { name: suggested }
}
