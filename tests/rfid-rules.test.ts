import test from 'node:test'
import assert from 'node:assert/strict'
import { pickSlot } from '../src/lib/rfid-rules'

test('kitchen: first tap in shift hours is IN, next is OUT', () => {
  assert.deepEqual(pickSlot({ kind: 'KITCHEN', shift2: false }, {}, '03:10'), { field: 'inTime', way: 'IN' })
  assert.deepEqual(pickSlot({ kind: 'KITCHEN', shift2: false }, { inTime: '03:10' }, '06:55'), { field: 'outTime', way: 'OUT' })
})

test('kitchen: a tap outside the default hours is refused', () => {
  const r = pickSlot({ kind: 'KITCHEN', shift2: false }, {}, '07:30')
  assert.ok('why' in r && r.ok === false)
})

test('kitchen with the Kitchen shift (3 to 8) can tap out at 7:30', () => {
  const r = pickSlot({ kind: 'KITCHEN', shift2: false, s1: ['03:00', '08:00'] }, { inTime: '03:05' }, '07:30')
  assert.deepEqual(r, { field: 'outTime', way: 'OUT' })
})

test('a custom shift replaces the default hours', () => {
  const shift = { kind: 'KITCHEN', shift2: false, s1: ['10:00', '15:00'] as const }
  assert.deepEqual(pickSlot(shift, {}, '10:05'), { field: 'inTime', way: 'IN' })
  assert.ok('why' in pickSlot(shift, {}, '04:00'))
})

test('delivery and office taps are not limited to shift hours', () => {
  assert.deepEqual(pickSlot({ kind: 'DELIVERY', shift2: false }, {}, '05:40'), { field: 'inTime', way: 'IN' })
  assert.deepEqual(pickSlot({ kind: 'OFFICE', shift2: false }, {}, '10:00'), { field: 'inTime', way: 'IN' })
})

test('someone marked absent is not recorded', () => {
  const r = pickSlot({ kind: 'KITCHEN', shift2: false }, { attendance: 'ABSENT' }, '04:00')
  assert.ok('why' in r && r.ok === false)
})

test('already IN and OUT is reported, not overwritten', () => {
  const r = pickSlot({ kind: 'KITCHEN', shift2: false }, { inTime: '03:00', outTime: '07:00' }, '06:59')
  assert.ok('why' in r && r.ok === true)
})
