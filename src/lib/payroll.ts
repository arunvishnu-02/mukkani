import { addDays, isSunday, keyOf } from './dates'

// Monthly salary from attendance (HRM).
// Working days = every day of the month except Sundays and office holidays.
// Pay = monthly salary / working days x days present, then + bonus - advance - other deductions.
// Late marks, half days, overtime and leave types are not counted yet (admin has not set those rules).
export type PayDay = { date: Date; attendance: string | null }

export function monthDays(month: string): Date[] {
  const [y, m] = month.split('-').map(Number)
  const out: Date[] = []
  for (let d = new Date(Date.UTC(y, m - 1, 1)); d.getUTCMonth() === m - 1; d = addDays(d, 1)) out.push(d)
  return out
}

export function payFigures(opts: { month: string; salary: number; days: PayDay[]; holidays: Set<string>; today: Date; joinDate?: Date | null }) {
  const all = monthDays(opts.month)
  const working = all.filter((d) => !isSunday(d) && !opts.holidays.has(keyOf(d)))
  const entered = new Map(opts.days.map((d) => [keyOf(d.date), d.attendance]))
  const present = working.filter((d) => entered.has(keyOf(d)) && entered.get(keyOf(d)) !== 'ABSENT').length
  // A past working day nobody entered (and not before the person joined) is not paid until it is entered.
  const missing = working.filter((d) => d <= opts.today && !entered.has(keyOf(d)) && (!opts.joinDate || d >= opts.joinDate)).length
  const absent = working.filter((d) => entered.get(keyOf(d)) === 'ABSENT').length
  const gross = working.length ? Math.round((opts.salary / working.length) * present) : 0
  return { workingDays: working.length, presentDays: present, absentDays: absent, missingDays: missing, gross }
}

export const netPay = (gross: number, bonus: number, advance: number, deduction: number) => Math.max(0, gross + bonus - advance - deduction)
