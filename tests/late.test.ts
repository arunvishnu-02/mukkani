import test from 'node:test'
import assert from 'node:assert/strict'
import { LATE_GRACE_MIN, lateMinutes, lateToday, shiftStart } from '../src/lib/late'

test('shift start: the person\'s shift, else the default for kitchen or delivery, none for office', () => {
  assert.equal(shiftStart({ kind: 'KITCHEN', shift: null }), '03:00')
  assert.equal(shiftStart({ kind: 'DELIVERY', shift: null }), '05:30')
  assert.equal(shiftStart({ kind: 'OFFICE', shift: null }), null)
  assert.equal(shiftStart({ kind: 'OFFICE', shift: { startTime: '10:00' } }), '10:00')
})

test('inside the grace is on time, after it is late', () => {
  assert.equal(LATE_GRACE_MIN, 10)
  assert.equal(lateMinutes('03:00', '03:10'), 0)
  assert.equal(lateMinutes('03:00', '03:11'), 11)
  assert.equal(lateMinutes('03:00', '02:50'), 0)
})

test('no start time or no IN time is never late', () => {
  assert.equal(lateMinutes(null, '10:00'), 0)
  assert.equal(lateMinutes('03:00', null), 0)
})

test('today: came in late', () => {
  assert.deepEqual(lateToday('03:00', '03:25', false, '09:00'), { kind: 'late', minutes: 25 })
})

test('today: on time is no warning', () => {
  assert.equal(lateToday('03:00', '03:05', false, '09:00'), null)
})

test('today: shift started and not in yet', () => {
  assert.deepEqual(lateToday('03:00', null, false, '03:40'), { kind: 'not-in', minutes: 40 })
  assert.equal(lateToday('03:00', null, false, '03:05'), null)
  assert.equal(lateToday('03:00', null, false, '02:00'), null)
})

test('today: someone marked absent or with no shift is not warned', () => {
  assert.equal(lateToday('03:00', null, true, '09:00'), null)
  assert.equal(lateToday(null, null, false, '09:00'), null)
})
