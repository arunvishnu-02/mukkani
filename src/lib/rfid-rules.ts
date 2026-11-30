import { SHIFT1, SHIFT2 } from './shifts'

export type DayTimes = { attendance?: string | null; inTime?: string | null; outTime?: string | null; inTime2?: string | null; outTime2?: string | null }
export type TimeField = 'inTime' | 'outTime' | 'inTime2' | 'outTime2'
export type Slot = { field: TimeField; way: 'IN' | 'OUT' } | { why: string; ok: boolean }

// Which attendance time a card tap fills. The first tap of a shift is IN, the next one OUT.
// Kitchen times follow the same shift hours as the Staff tracking form, so the form still saves.
export function pickSlot(person: { kind: string; shift2: boolean }, day: DayTimes, time: string): Slot {
  if (day.attendance === 'ABSENT') return { why: 'marked absent, ask admin', ok: false }
  const inside = ([from, to]: readonly [string, string]) => time >= from && time <= to
  let pair: [TimeField, TimeField] = ['inTime', 'outTime']
  if (person.kind === 'KITCHEN') {
    if (person.shift2 && inside(SHIFT2)) pair = ['inTime2', 'outTime2']
    else if (!inside(SHIFT1)) return { why: 'outside shift time, ask admin', ok: false }
  }
  if (!day[pair[0]]) return { field: pair[0], way: 'IN' }
  if (!day[pair[1]]) return time >= day[pair[0]]! ? { field: pair[1], way: 'OUT' } : { why: 'time is before IN, ask admin', ok: false }
  return { why: 'already IN and OUT', ok: true }
}
