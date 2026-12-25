import { UI_MESSAGES } from './messages.js'

/** Welcome header source: plain text, a file/Blob, a URL, or a callback. */
export type WelcomeSource =
  | string
  | boolean
  | (() => string | Promise<string>)
  | { file: Blob }
  | { url: string }

/** Resolve any WelcomeSource into the final header text. */
export function resolveWelcome(welcome: WelcomeSource): Promise<string | null> {
  if (welcome === false) return Promise.resolve(null)
  if (welcome === true || welcome === undefined) {
    return Promise.resolve(
      `${UI_MESSAGES.welcomeTitle}\n${UI_MESSAGES.welcomeHint}\n${UI_MESSAGES.welcomeHelp}`,
    )
  }
  if (typeof welcome === 'string') return Promise.resolve(welcome)
  if (typeof welcome === 'function') {
    return Promise.resolve(welcome())
  }
  if ('file' in welcome && welcome.file) {
    return welcome.file.text()
  }
  if ('url' in welcome && welcome.url) {
    return fetch(welcome.url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.text()
      })
  }
  return Promise.resolve(null)
}
