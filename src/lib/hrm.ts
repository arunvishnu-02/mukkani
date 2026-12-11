import 'server-only'
import { db } from '@/lib/db'
import { day, keyOf } from '@/lib/dates'
import { holidaySet } from '@/lib/queries'
import { lateToday, nowIST, shiftStart, type LateKind } from '@/lib/late'

export type LateNow = { id: string; name: string; kind: LateKind; minutes: number; start: string; inTime: string | null }

// Everyone who is late today (came in after the grace) or whose shift has started and who is not in yet.
// Nothing on Sundays and office holidays, and nothing for people marked absent.
export async function lateNow(): Promise<LateNow[]> {
  const today = day(0)
  if (today.getUTCDay() === 0 || (await holidaySet()).has(keyOf(today))) return []
  const [staff, rows] = await Promise.all([
    db.staff.findMany({ where: { active: true }, include: { shift: true } }),
    db.staffDay.findMany({ where: { date: today }, select: { staffId: true, inTime: true, attendance: true } }),
  ])
  const now = nowIST()
  const out: LateNow[] = []
  for (const s of staff) {
    if (s.joinDate && s.joinDate > today) continue
    const start = shiftStart(s)
    const r = rows.find((x) => x.staffId === s.id)
    const l = lateToday(start, r?.inTime ?? null, r?.attendance === 'ABSENT', now)
    if (l) out.push({ id: s.id, name: s.name, kind: l.kind, minutes: l.minutes, start: start!, inTime: r?.inTime ?? null })
  }
  return out.sort((a, b) => b.minutes - a.minutes)
}
