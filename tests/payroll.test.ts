import test from 'node:test'
import assert from 'node:assert/strict'
import { FREE_LEAVE, monthDays, netPay, payFigures } from '../src/lib/payroll'

const D = (s: string) => new Date(`${s}T00:00:00Z`)
// December 2026: 31 days, 4 Sundays (6, 13, 20, 27) -> 27 working days
const dec = (absent: number, present: number) => {
  const days: { date: Date; attendance: string }[] = []
  let n = 0
  for (const d of monthDays('2026-12')) {
    if (d.getUTCDay() === 0) continue
    if (n < absent) days.push({ date: d, attendance: 'ABSENT' })
    else if (n < absent + present) days.push({ date: d, attendance: 'PRESENT' })
    n++
  }
  return days
}
const figs = (days: ReturnType<typeof dec>, extra: Partial<Parameters<typeof payFigures>[0]> = {}) =>
  payFigures({ month: '2026-12', salary: 27000, days, holidays: new Set(), today: D('2026-12-31'), ...extra })

test('Sundays are never working days', () => {
  assert.equal(figs([]).workingDays, 27)
})

test('an office holiday is not a working day', () => {
  assert.equal(figs([], { holidays: new Set(['2026-12-25']) }).workingDays, 26)
})

test('full attendance pays the full salary', () => {
  const f = figs(dec(0, 27))
  assert.equal(f.gross, 27000)
  assert.equal(f.absentDays, 0)
})

test('the first 2 absent days a month are paid leave', () => {
  assert.equal(FREE_LEAVE, 2)
  assert.equal(figs(dec(1, 26)).gross, 27000)
  const two = figs(dec(2, 25))
  assert.equal(two.gross, 27000)
  assert.equal(two.paidLeave, 2)
  assert.equal(two.cutDays, 0)
})

test('from the 3rd absent day one day of pay is cut for each', () => {
  const three = figs(dec(3, 24))
  assert.equal(three.cutDays, 1)
  assert.equal(three.gross, 26000) // 27000 / 27 = 1000 a day, 25 paid days
  const five = figs(dec(5, 22))
  assert.equal(five.cutDays, 3)
  assert.equal(five.gross, 24000)
})

test('days nobody entered are not paid and are counted as missing', () => {
  const f = figs(dec(0, 10))
  assert.equal(f.presentDays, 10)
  assert.equal(f.missingDays, 17)
  assert.equal(f.gross, 10000)
})

test('future days are not missing yet', () => {
  const f = figs(dec(0, 5), { today: D('2026-12-07') })
  assert.equal(f.missingDays, 1) // Dec 7 (Monday) is today and has no entry; Dec 6 is a Sunday
})

test('days before the joining date are not missing', () => {
  const f = figs([], { today: D('2026-12-31'), joinDate: D('2026-12-20') })
  assert.equal(f.missingDays, 10) // 21,22,23,24,25,26,28,29,30,31
})

test('net pay adds bonus, takes off advance and other cuts, and never goes below 0', () => {
  assert.equal(netPay(20000, 500, 1000, 250), 19250)
  assert.equal(netPay(1000, 0, 5000, 0), 0)
})
