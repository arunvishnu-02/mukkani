import { SHIFT1, SHIFT2 } from './shifts'

export type DayTimes = { attendance?: string | null; inTime?: string | null; outTime?: string | null; inTime2?: string | null; outTime2?: string | null }
export type TimeField = 'inTime' | 'outTime' | 'inTime2' | 'outTime2'
export type Slot = { field: TimeField; way: 'IN' | 'OUT' } | { why: string; ok: boolean }

// Which attendance time a card tap fills. The first tap of a shift is IN, the next one OUT.
// Kitchen times follow the same shift hours as the Staff tracking form, so the form still saves.
// A person's own shift hours (set in HRM › Shifts) replace the default ones: s1 for the first shift, s2 for the second.
export function pickSlot(person: { kind: string; shift2: boolean; s1?: readonly [string, string]; s2?: readonly [string, string] }, day: DayTimes, time: string): Slot {
  if (day.attendance === 'ABSENT') return { why: 'marked absent, ask admin', ok: false }
  const inside = ([from, to]: readonly [string, string]) => time >= from && time <= to
  let pair: [TimeField, TimeField] = ['inTime', 'outTime']
  if (person.kind === 'KITCHEN') {
    if ((person.shift2 || person.s2) && inside(person.s2 ?? SHIFT2)) pair = ['inTime2', 'outTime2']
    else if (!inside(person.s1 ?? SHIFT1)) return { why: 'outside shift time, ask admin', ok: false }
  }
  if (!day[pair[0]]) return { field: pair[0], way: 'IN' }
  if (!day[pair[1]]) return time >= day[pair[0]]! ? { field: pair[1], way: 'OUT' } : { why: 'time is before IN, ask admin', ok: false }
  return { why: 'already IN and OUT', ok: true }
}

export type HourTap = { id: string; staffId: string | null; field: string | null; at: Date; test: boolean }
export type Worked = { seconds: number | null; total: number | null; note: 'working' | 'no-out' | 'no-in' | null }

const istDay = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10)

// "7h 05m 09s"
export function hms(seconds: number) {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${Math.floor(seconds / 3600)}h ${two(Math.floor((seconds % 3600) / 60))}m ${two(seconds % 60)}s`
}

// Worked time for each IN or OUT tap: OUT minus IN of the same shift and day, to the second.
// total is filled when a person finished both shifts that day (their hours for the whole day so far).
export function workedTimes(taps: HourTap[], now = new Date()): Map<string, Worked> {
  const out = new Map<string, Worked>()
  const open = new Map<string, HourTap>()
  const day = new Map<string, number>()
  for (const t of [...taps].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    if (!t.staffId || !t.field) continue
    const who = `${t.staffId}|${istDay(t.at)}|${t.test}`
    const shift = `${who}|${t.field.endsWith('2') ? 2 : 1}`
    if (t.field.startsWith('in')) {
      open.set(shift, t)
      out.set(t.id, { seconds: null, total: null, note: istDay(t.at) === istDay(now) ? 'working' : 'no-out' })
      continue
    }
    const start = open.get(shift)
    if (!start) {
      out.set(t.id, { seconds: null, total: null, note: 'no-in' })
      continue
    }
    open.delete(shift)
    const seconds = Math.floor(t.at.getTime() / 1000) - Math.floor(start.at.getTime() / 1000)
    const before = day.get(who)
    day.set(who, (before ?? 0) + seconds)
    out.set(start.id, { seconds: null, total: null, note: null })
    out.set(t.id, { seconds, total: before == null ? null : before + seconds, note: null })
  }
  return out
}
