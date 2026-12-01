import { CARD, deviceKeyOk, readerSeen, recordTap } from '@/lib/rfid'

export const dynamic = 'force-dynamic'
const say = (text: string, status = 200) => new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })

// The RFID reader posts a card number here with its device key. It can only record taps; it reads nothing else.
export async function POST(req: Request) {
  if (!(await deviceKeyOk(req.headers.get('x-device-key') ?? ''))) return say('NO Wrong device key', 403)
  if (!(Number(req.headers.get('content-length')) <= 64)) return say('NO Bad request', 400)
  const uid = (await req.text()).trim().toUpperCase()
  // "I am here" message from the reader. PINGFAULT means its card sensor does not answer.
  if (uid === 'PING' || uid === 'PINGFAULT') {
    await readerSeen(uid === 'PING')
    return say('OK online')
  }
  if (!CARD.test(uid)) return say('NO Bad request', 400)
  await readerSeen(true)
  return say(await recordTap(uid))
}
