import { CARD, deviceKeyOk, readerSeen, recordTap, saveWifiNote, takeQueuedWifi } from '@/lib/rfid'

export const dynamic = 'force-dynamic'
const PING = /^(PING|PINGFAULT)(?: ((?:\d{1,3}\.){3}\d{1,3}))?$/
const say = (text: string, status = 200) => new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })

// The RFID reader posts a card number here with its device key. It can only record taps; it reads nothing else.
export async function POST(req: Request) {
  if (!(await deviceKeyOk(req.headers.get('x-device-key') ?? ''))) return say('NO Wrong device key', 403)
  if (!(Number(req.headers.get('content-length')) <= 300)) return say('NO Bad request', 400)
  const text = (await req.text()).trim()
  // The reader tells how a Wi-Fi change ended (it was sent to the reader earlier, see takeQueuedWifi).
  if (text.startsWith('WIFIRESULT ')) {
    await saveWifiNote(text.slice(11, 250))
    return say('OK noted')
  }
  const uid = text.toUpperCase()
  // "I am here" message from the reader, with its own address after it: "PING 192.168.0.20".
  // PINGFAULT means its card sensor does not answer.
  const ping = PING.exec(uid)
  if (ping) {
    await readerSeen(ping[1] === 'PING', ping[2])
    return say((await takeQueuedWifi()) ?? 'OK online')
  }
  if (!CARD.test(uid)) return say('NO Bad request', 400)
  await readerSeen(true)
  return say(await recordTap(uid))
}
