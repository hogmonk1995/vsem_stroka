/** Browser-safe stand-ins for Node fs/path used by terminal History when bundled for the web. */
export async function mkdir(): Promise<void> {}
export async function rename(): Promise<void> {}
export async function writeFile(): Promise<void> {}
export async function readFile(): Promise<string> {
  throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
}
export function dirname(path: string): string {
  const index = path.lastIndexOf('/')
  return index < 0 ? '.' : path.slice(0, index) || '/'
}
