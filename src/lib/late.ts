import { DELIVERY_IN, SHIFT1 } from './shifts'

// Late = the IN time is after the shift start plus a short grace. Only a warning: it does not cut pay.
export const LATE_GRACE_MIN = 10

export const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

// The time this person should be in by: their shift's start, else the default for kitchen or delivery. Office staff
// without a shift have no start time, so they are never marked late.
export function shiftStart(p: { kind: string; shift: { startTime: string } | null }): string | null {
  if (p.shift) return p.shift.startTime
  if (p.kind === 'KITCHEN') return SHIFT1[0]
  if (p.kind === 'DELIVERY') return DELIVERY_IN
  return null
}

// Minutes after the shift start when the person came in, or 0 when on time (inside the grace) or when there is no start time.
export function lateMinutes(start: string | null, inTime: string | null): number {
  if (!start || !inTime) return 0
  const m = toMin(inTime) - toMin(start)
  return m > LATE_GRACE_MIN ? m : 0
}

// For today: came in late, or the shift started more than the grace ago and the person is not in yet.
export type LateKind = 'late' | 'not-in'
export function lateToday(start: string | null, inTime: string | null, absent: boolean, nowHHMM: string): { kind: LateKind; minutes: number } | null {
  if (!start || absent) return null
  const m = lateMinutes(start, inTime)
  if (inTime) return m > 0 ? { kind: 'late', minutes: m } : null
  const waited = toMin(nowHHMM) - toMin(start)
  return waited > LATE_GRACE_MIN ? { kind: 'not-in', minutes: waited } : null
}

export const nowIST = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date())

export const minutesText = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`)
