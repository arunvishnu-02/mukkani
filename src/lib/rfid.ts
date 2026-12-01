import 'server-only'
import { createHash, timingSafeEqual } from 'node:crypto'
import { db } from '@/lib/db'
import { day } from '@/lib/dates'
import { pickSlot, type DayTimes } from '@/lib/rfid-rules'

export const KEY_SETTING = 'rfidKeyHash'
export const MODE_SETTING = 'rfidMode'
export const SEEN_SETTING = 'rfidSeen'
// The reader says it is there every 15 seconds. Three missed messages mean offline.
const ONLINE_MS = 50_000
export type ReaderState = { state: 'online' | 'fault' | 'offline'; ago: number | null; lastTap: string | null }

// Remembers when the reader was last heard from, and whether its card sensor answers.
export async function readerSeen(sensorOk: boolean) {
  const value = `${Date.now()}|${sensorOk ? 'ok' : 'fault'}`
  await db.setting.upsert({ where: { key: SEEN_SETTING }, create: { key: SEEN_SETTING, value }, update: { value } })
}

export async function readerState(): Promise<ReaderState> {
  const [seen, tap] = await Promise.all([db.setting.findUnique({ where: { key: SEEN_SETTING } }), db.rfidScan.findFirst({ orderBy: { at: 'desc' }, select: { id: true } })])
  const [at, sensor] = seen?.value.split('|') ?? []
  const ms = at ? Date.now() - Number(at) : null
  const state = ms == null || ms > ONLINE_MS ? 'offline' : sensor === 'fault' ? 'fault' : 'online'
  return { state, ago: ms == null ? null : Math.max(0, Math.round(ms / 1000)), lastTap: tap?.id ?? null }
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
  const slot = pickSlot(person, today, time)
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
