// The browser talks to the reader directly (same Wi-Fi). No address is typed in: it tries the address the
// reader last reported, then its own name on the Wi-Fi.
export const READER_NAME = 'mukkani-reader.local'

export async function callReader(known: string, path: string, init: RequestInit = {}, ms = 6000): Promise<Response> {
  let last: unknown = new Error('no reader')
  for (const host of new Set([known, READER_NAME].filter(Boolean))) {
    try {
      return await fetch(`http://${host}${path}`, { ...init, signal: AbortSignal.timeout(ms) })
    } catch (e) {
      last = e
    }
  }
  throw last
}
