import 'server-only'
import { createHash, timingSafeEqual } from 'node:crypto'
import { db } from '@/lib/db'
import { day } from '@/lib/dates'
import { pickSlot, type DayTimes } from '@/lib/rfid-rules'

export const KEY_SETTING = 'rfidKeyHash'
export const MODE_SETTING = 'rfidMode'
export const SEEN_SETTING = 'rfidSeen'
export const IP_SETTING = 'rfidIp'
// A Wi-Fi change typed on the admin page, handed to the reader with its next online message (within 15 seconds).
export const WIFI_SETTING = 'rfidWifiQueue'
export const WIFI_RESULT_SETTING = 'rfidWifiResult'
const WIFI_WAIT_MS = 10 * 60_000
// The reader says it is there every 15 seconds. Three missed messages mean offline.
const ONLINE_MS = 50_000
export type ReaderState = { state: 'online' | 'fault' | 'offline'; ago: number | null; lastTap: string | null; ip: string | null; wifi: { waiting: boolean; note: string | null } }

// Remembers when the reader was last heard from, and whether its card sensor answers.
// The reader adds its own address to the message ("PING 192.168.0.20"), so the admin page can show it.
export async function readerSeen(sensorOk: boolean, ip?: string) {
  const put = (key: string, value: string) => db.setting.upsert({ where: { key }, create: { key, value }, update: { value } })
  await put(SEEN_SETTING, `${Date.now()}|${sensorOk ? 'ok' : 'fault'}`)
  if (ip) await put(IP_SETTING, ip)
}

const safe = (json: string): { ssid?: string; pass?: string; at?: number } => {
  try { return JSON.parse(json) ?? {} } catch { return {} }
}

// The Wi-Fi change waiting for the reader, as the reply to its online message. It is handed over once and then deleted.
export async function takeQueuedWifi(): Promise<string | null> {
  const row = await db.setting.findUnique({ where: { key: WIFI_SETTING } })
  if (!row) return null
  const taken = await db.setting.deleteMany({ where: { key: WIFI_SETTING, value: row.value } })
  const q = safe(row.value)
  if (!taken.count || !q.ssid || Date.now() - (q.at ?? 0) > WIFI_WAIT_MS) return null
  await saveWifiNote('Sent to the reader. Waiting for its answer.')
  return `WIFI ${encodeURIComponent(q.ssid)} ${encodeURIComponent(q.pass ?? '')}`
}

export const saveWifiNote = (text: string) => db.setting.upsert({ where: { key: WIFI_RESULT_SETTING }, create: { key: WIFI_RESULT_SETTING, value: `${Date.now()}|${text}` }, update: { value: `${Date.now()}|${text}` } })

export async function readerState(): Promise<ReaderState> {
  const [seen, tap, ip, queued, result] = await Promise.all([
    db.setting.findUnique({ where: { key: SEEN_SETTING } }),
    db.rfidScan.findFirst({ orderBy: { at: 'desc' }, select: { id: true } }),
    db.setting.findUnique({ where: { key: IP_SETTING } }),
    db.setting.findUnique({ where: { key: WIFI_SETTING } }),
    db.setting.findUnique({ where: { key: WIFI_RESULT_SETTING } }),
  ])
  const waiting = !!queued && Date.now() - (Number(safe(queued.value).at) || 0) < WIFI_WAIT_MS
  const [rAt, ...rText] = result?.value.split('|') ?? []
  const note = result && Date.now() - Number(rAt) < 30 * 60_000 ? rText.join('|') : null
  const [at, sensor] = seen?.value.split('|') ?? []
  const ms = at ? Date.now() - Number(at) : null
  const state = ms == null || ms > ONLINE_MS ? 'offline' : sensor === 'fault' ? 'fault' : 'online'
  return { state, ago: ms == null ? null : Math.max(0, Math.round(ms / 1000)), lastTap: tap?.id ?? null, ip: ip?.value ?? null, wifi: { waiting, note } }
}
export const CARD = /^[0-9A-F]{8,20}$/
export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex')

export async function deviceKeyOk(key: string) {
  const row = await db.setting.findUnique({ where: { key: KEY_SETTING } })
  if (!row || !key) return false
  const a = Buffer.from(hashKey(key))
  const b = Buffer.from(row.value)
  return a.length === b.length && timingSafeEqual(a, b)
}

// Test mode (the default) records taps only and never writes staff attendance.
export async function rfidLive() {
  return (await db.setting.findUnique({ where: { key: MODE_SETTING } }))?.value === 'live'
}

const hhmm = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date())

// One card tap. Returns the short line shown by the reader: "OK Name IN" or "NO reason".
export async function recordTap(uid: string): Promise<string> {
  const test = !(await rfidLive())
  const person = await db.staff.findUnique({ where: { cardUid: uid } })
  const log = async (result: string, more: { field?: string; time?: string; saved?: boolean } = {}) => {
    await db.rfidScan.create({ data: { uid, staffId: person?.id ?? null, result, test, ...more } })
    return result
  }
  if (!person || !person.active) return log('NO Unknown card')
  // The reader's screen and serial monitor show plain letters only.
  const name = person.name.replace(/[^\x20-\x7E]/g, '').trim() || 'Staff'
  const recent = await db.rfidScan.findFirst({ where: { staffId: person.id, test, field: { not: null }, at: { gte: new Date(Date.now() - (test ? 10_000 : 120_000)) } } })
  if (recent) return log(`OK ${name} already recorded`)
  const date = day(0)
  const time = hhmm()
  let today: DayTimes
  if (test) {
    // Test mode works from today's test taps, so real attendance is not even read.
    const since = new Date(date.getTime() - 5.5 * 3_600_000)
    const taps = await db.rfidScan.findMany({ where: { staffId: person.id, test: true, field: { not: null }, at: { gte: since } } })
    today = Object.fromEntries(taps.map((t) => [t.field!, t.time]))
  } else {
    today = (await db.staffDay.findUnique({ where: { staffId_date: { staffId: person.id, date } } })) ?? {}
  }
  const shifts = person.shiftId || person.shift2Id ? await db.shift.findMany({ where: { id: { in: [person.shiftId, person.shift2Id].filter((x): x is string => !!x) } } }) : []
  const hours = (sid: string | null) => { const x = shifts.find((h) => h.id === sid); return x ? ([x.startTime, x.endTime] as const) : undefined }
  const slot = pickSlot({ ...person, s1: hours(person.shiftId), s2: hours(person.shift2Id) }, today, time)
  if (!('field' in slot)) return log(`${slot.ok ? 'OK' : 'NO'} ${name} ${slot.why}`, { time })
  const done = `OK ${name} ${slot.way}`
  if (test) return log(`${done} (test)`, { field: slot.field, time })
  // Live: fill only an empty time. Anything typed by hand is never replaced.
  await db.staffDay.createMany({ data: [{ staffId: person.id, date }], skipDuplicates: true })
  const open = { staffId: person.id, date, OR: [{ attendance: null }, { attendance: { not: 'ABSENT' } }] }
  const wrote = await db.staffDay.updateMany({ where: { ...open, [slot.field]: null }, data: { [slot.field]: time } })
  if (!wrote.count) return log(`NO ${name} not saved, ask admin`, { time })
  await db.staffDay.updateMany({ where: { staffId: person.id, date, attendance: null }, data: { attendance: 'PRESENT' } })
  return log(done, { field: slot.field, time, saved: true })
}
