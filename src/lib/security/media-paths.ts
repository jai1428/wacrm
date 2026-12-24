/**
 * Turn app media URLs (/api/media/<bucket>/<path>) into storage paths,
 * keeping only files that belong to the given workspace.
 */
export function storagePathsFor(urls: readonly string[], accountId: string): Map<string, string[]> {
  const byBucket = new Map<string, string[]>()
  const prefix = `account-${accountId.toLowerCase()}/`
  for (const url of urls) {
    const m = /^\/api\/media\/(chat-media|flow-media)\/([^?#]+)/.exec(url)
    if (!m) continue
    let path: string
    try {
      path = decodeURIComponent(m[2])
    } catch {
      continue
    }
    if (!path.toLowerCase().startsWith(prefix) || path.includes('..')) continue
    const list = byBucket.get(m[1]) ?? []
    if (!list.includes(path)) list.push(path)
    byBucket.set(m[1], list)
  }
  return byBucket
}
