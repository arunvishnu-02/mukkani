import test from 'node:test'
import assert from 'node:assert/strict'
import { callDays, planPackage } from '../src/lib/plan'
import { keyOf } from '../src/lib/dates'

const D = (s: string) => new Date(`${s}T00:00:00Z`)
const delivered = (from: string, to: string) => {
  const out: { date: Date; status: 'DELIVERED' }[] = []
  for (let d = D(from); d <= D(to); d = new Date(d.getTime() + 864e5)) if (d.getUTCDay() !== 0) out.push({ date: d, status: 'DELIVERED' })
  return out
}
const start = D('2026-11-02') // Monday

test('a monthly pack is 26 delivery days, Sundays skipped', () => {
  const p = planPackage({ start, attendance: [], today: D('2026-11-02') })
  assert.equal(keyOf(p.end!), '2026-12-01')
})

test('an absent day moves the end date forward by one delivery day', () => {
  const p = planPackage({ start, attendance: [{ date: D('2026-11-03'), status: 'ABSENT' }], today: D('2026-11-02') })
  assert.equal(keyOf(p.end!), '2026-12-02')
})

test('a long leave pushes the end date out and is still worked out after 4 months', () => {
  const att = delivered('2026-11-02', '2026-11-07')
  const p = planPackage({ start, attendance: att, today: D('2027-02-20'), pause: { from: D('2026-11-09'), until: D('2027-02-10') } })
  assert.ok(p.end, 'end date must exist for a 3 month leave')
  assert.ok(p.end! > D('2027-02-10'))
})

test('while paused with no return date the end is unknown', () => {
  const att = delivered('2026-11-02', '2026-11-07')
  const p = planPackage({ start, attendance: att, today: D('2026-11-20'), pause: { from: D('2026-11-09'), until: null } })
  assert.equal(p.end, null)
})

test('leave days saved as Absent keep the end date after the pause is cleared', () => {
  const att: { date: Date; status: 'DELIVERED' | 'ABSENT' }[] = delivered('2026-11-02', '2026-11-07')
  for (let d = D('2026-11-09'); d <= D('2026-11-30'); d = new Date(d.getTime() + 864e5)) if (d.getUTCDay() !== 0) att.push({ date: d, status: 'ABSENT' })
  const before = planPackage({ start, attendance: delivered('2026-11-02', '2026-11-07'), today: D('2026-12-05'), pause: { from: D('2026-11-09'), until: D('2026-11-30') } })
  const after = planPackage({ start, attendance: att, today: D('2026-12-05'), pause: null })
  assert.equal(keyOf(after.end!), keyOf(before.end!))
})

test('call days: day 1 only for the first month, day 15 for everyone, day 26 renewal', () => {
  assert.deepEqual(callDays(1), [1, 15, 26])
  assert.deepEqual(callDays(2), [15, 26])
  assert.deepEqual(callDays(7), [15, 26])
})
