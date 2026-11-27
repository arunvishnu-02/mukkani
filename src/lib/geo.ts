import 'server-only'
import { db } from '@/lib/db'

export function mapsUrl(lat: number, lng: number) {
  return `https://www.google.com/maps?q=${lat},${lng}`
}

function km(aLat: number, aLng: number, bLat: number, bLng: number) {
  const r = (x: number) => (x * Math.PI) / 180
  const dLat = r(bLat - aLat)
  const dLng = r(bLng - aLng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(dLng / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}

// Region = the nearest region centre within 25 km. Region centres are set by the admin.
export async function nearestRegionId(lat: number, lng: number) {
  const regions = await db.region.findMany({ where: { lat: { not: null }, lng: { not: null } } })
  let best: { id: string; d: number } | null = null
  for (const r of regions) {
    const d = km(lat, lng, r.lat!, r.lng!)
    if (!best || d < best.d) best = { id: r.id, d }
  }
  return best && best.d <= 25 ? best.id : null
}

// Address from OpenStreetMap (free, no key). Best effort: returns null when offline or slow.
export async function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  if (process.env.REVERSE_GEOCODE === 'off') return null
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=0`,
      { headers: { 'User-Agent': 'mukkani-crm/1.0', 'Accept-Language': 'en' }, signal: AbortSignal.timeout(4000) },
    )
    if (!res.ok) return null
    const j = (await res.json()) as { display_name?: string }
    return j.display_name?.split(', ').slice(0, 5).join(', ') ?? null
  } catch {
    return null
  }
}

const NUM = '(-?\\d{1,2}(?:\\.\\d+)?)\\s*,\\s*(-?\\d{1,3}(?:\\.\\d+)?)'
const PATTERNS = [
  /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/, // place data
  /\/(?:dir|place)\/\/?(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/, // /dir/10.85,78.69 or /dir//10.85,78.69: the pin itself
  /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/, // map view centre (last choice):  .../@10.86,78.69,17z
  new RegExp(`[?&](?:q|ll|query|destination|center|daddr|saddr)=${NUM}`), // ?q=10.86,78.69
  /^\s*(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)\s*$/, // "10.86, 78.69"
  /(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})/, // "10.8620, 78.6930" inside other text
]

// A link can be wrapped in other links (Google's consent page, share pages), so it is decoded up to 3 times.
const decode = (s: string) => {
  let t = s
  for (let i = 0; i < 3; i++) {
    try {
      const d = decodeURIComponent(t)
      if (d === t) break
      t = d
    } catch {
      break
    }
  }
  return t
}

function findPoint(text: string) {
  const t = decode(text)
  for (const p of PATTERNS) {
    const m = t.match(p)
    if (m) {
      const lat = Number(m[1])
      const lng = Number(m[2])
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng }
    }
  }
  return null
}

const GOOGLE_HOST = /^(?:(?:www|maps|consent)\.)?google\.(?:com|co\.in|in)$|^(?:maps\.app\.goo\.gl|app\.goo\.gl|goo\.gl|g\.co|share\.google)$/i
// Only real Google addresses are ever opened by the server.
const isGoogle = (u: string) => {
  try {
    const x = new URL(u)
    return (x.protocol === 'https:' || x.protocol === 'http:') && !x.port && GOOGLE_HOST.test(x.hostname)
  } catch {
    return false
  }
}

// A pasted Google Maps link (long, maps.google.com or maps.app.goo.gl short link) or "lat, lng" -> a point.
export async function pointFromText(text: string): Promise<{ lat: number; lng: number } | null> {
  const direct = findPoint(text)
  if (direct) return direct
  const url = text.match(/https?:\/\/[^\s<>"']+/)?.[0]
  if (!url || !isGoogle(url)) return null
  // Short links: follow the redirects and read the point from the address, or from the page Google sends back.
  try {
    let at = url
    for (let i = 0; i < 6; i++) {
      if (!isGoogle(at)) return null
      const res = await fetch(at, {
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
        headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', 'Accept-Language': 'en' },
      })
      const next = res.headers.get('location')
      if (!next) {
        if (!res.ok) return null
        const body = (await res.text()).slice(0, 400_000)
        // The page holds the point in its address (canonical/og:url) or in a static-map picture ("center=lat%2Clng").
        return findPoint(body.match(/<link[^>]+rel="canonical"[^>]+href="([^"]+)"/)?.[1] ?? '') ?? findPoint(body.match(/content="([^"]*(?:center|markers)=[^"]+)"/)?.[1] ?? '') ?? findPoint(body.match(/https:\/\/www\.google\.[a-z.]+\/maps\/[^"'\s\\]*@-?\d+\.\d+,-?\d+\.\d+[^"'\s\\]*/)?.[0] ?? '') ?? findPoint(body.match(/!3d-?\d+\.\d+!4d-?\d+\.\d+/)?.[0] ?? '')
      }
      at = new URL(next, at).toString()
      const p = findPoint(at)
      if (p) return p
    }
  } catch {
    return null
  }
  return null
}
