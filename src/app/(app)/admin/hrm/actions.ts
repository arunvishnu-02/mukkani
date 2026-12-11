'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUser } from '@/lib/auth'
import { day, isDay, parseDay } from '@/lib/dates'
import { holidaySet } from '@/lib/queries'
import { netPay, payFigures } from '@/lib/payroll'

// HRM (admin only): employees, shifts and monthly payslips.
const s = (f: FormData, k: string) => {
  const v = String(f.get(k) ?? '').trim()
  return v === '' ? null : v
}
const date = (f: FormData, k: string) => (isDay(s(f, k)) ? parseDay(s(f, k)!) : null)
const uuid = (f: FormData, k = 'id') => z.string().uuid().parse(s(f, k))
const withQ = (url: string, q: string) => `${url}${url.includes('?') ? '&' : '?'}${q}`
const fail = (url: string, msg: string): never => redirect(withQ(url, `error=${encodeURIComponent(msg)}`))
const back = (f: FormData, fallback: string) => {
  const b = s(f, 'back')
  return b && b.startsWith('/admin/hrm') ? b : fallback
}
function done(url: string): never {
  revalidatePath('/', 'layout')
  redirect(url)
}
const money = (f: FormData, k: string) => {
  const v = s(f, k)
  if (v == null) return 0
  const n = Number(v.replace(/,/g, ''))
  return Number.isFinite(n) && n >= 0 && n <= 10_000_000 ? Math.round(n) : NaN
}
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

export async function saveEmployee(form: FormData) {
  await requireUser(['ADMIN'])
  const self = back(form, '/admin/hrm')
  const editing = s(form, 'id') ? uuid(form) : null
  const formUrl = withQ(self, editing ? `edit=${editing}` : 'add=1')
  const name = s(form, 'name')
  if (!name) fail(formUrl, 'Enter the name')
  const kind = s(form, 'kind') === 'DELIVERY' ? 'DELIVERY' : s(form, 'kind') === 'OFFICE' ? 'OFFICE' : 'KITCHEN'
  const text = (k: string, max: number) => s(form, k)?.slice(0, max) ?? null
  const salary = money(form, 'salary')
  if (Number.isNaN(salary)) fail(formUrl, 'Enter the monthly salary in rupees, numbers only')
  const code = text('employeeCode', 20)?.toUpperCase() ?? null
  if (code) {
    const taken = await db.staff.findUnique({ where: { employeeCode: code } })
    if (taken && taken.id !== editing) fail(formUrl, `Employee code ${code} already belongs to ${taken.name}`)
  }
  const card = form.has('cardUid') ? (s(form, 'cardUid')?.toUpperCase() ?? null) : undefined
  if (card) {
    if (!/^[0-9A-F]{8,20}$/.test(card)) fail(formUrl, 'That card number is not valid')
    const taken = await db.staff.findUnique({ where: { cardUid: card } })
    if (taken && taken.id !== editing) fail(formUrl, `That card already belongs to ${taken.name}`)
  }
  const shiftOf = async (k: string) => {
    const v = s(form, k)
    if (!v || !z.string().uuid().safeParse(v).success) return null
    return (await db.shift.findUnique({ where: { id: v }, select: { id: true } }))?.id ?? null
  }
  const data = {
    name: name!, kind, phone: s(form, 'phone'),
    designation: text('designation', 60), employeeCode: code, salary: salary || null, bankDetails: text('bankDetails', 200),
    shiftId: await shiftOf('shiftId'), shift2Id: await shiftOf('shift2Id'),
    shift2: kind === 'KITCHEN' && !!(await shiftOf('shift2Id')),
    dob: date(form, 'dob'), joinDate: date(form, 'joinDate'), address: text('address', 300),
    emergencyName: text('emergencyName', 80), emergencyPhone: text('emergencyPhone', 20), notes: text('notes', 500),
    ...(card !== undefined ? { cardUid: card } : {}),
  }
  if (editing) await db.staff.update({ where: { id: editing }, data })
  else await db.staff.create({ data })
  done(withQ(self, `saved=${editing ? 'changed' : 'new'}`))
}

// Remove = off the list but every old record stays. Add back = on the list again.
export async function setEmployeeActive(form: FormData) {
  await requireUser(['ADMIN'])
  await db.staff.update({ where: { id: uuid(form) }, data: { active: s(form, 'active') === 'yes' } })
  done(back(form, '/admin/hrm'))
}

// Delete for good: only for someone with no attendance, card taps or payslips (added by mistake).
// Anyone with a history is removed instead, so no record is ever lost.
export async function deleteEmployee(form: FormData) {
  await requireUser(['ADMIN'])
  const self = back(form, '/admin/hrm')
  const sid = uuid(form)
  const [days, scans, slips] = await Promise.all([db.staffDay.count({ where: { staffId: sid } }), db.rfidScan.count({ where: { staffId: sid } }), db.payslip.count({ where: { staffId: sid } })])
  if (days + scans + slips > 0) fail(self, 'This person has attendance or pay records, so they cannot be deleted. Use Remove instead; the records stay.')
  await db.staff.delete({ where: { id: sid } })
  done(withQ(self, 'saved=deleted'))
}

export async function saveShift(form: FormData) {
  await requireUser(['ADMIN'])
  const self = back(form, '/admin/hrm/shifts')
  const editing = s(form, 'id') ? uuid(form) : null
  const formUrl = withQ(self, editing ? `edit=${editing}` : 'add=1')
  const name = s(form, 'name')?.slice(0, 40)
  const startTime = s(form, 'startTime')
  const endTime = s(form, 'endTime')
  if (!name) fail(formUrl, 'Enter the shift name')
  if (!startTime || !endTime || !HHMM.test(startTime) || !HHMM.test(endTime)) fail(formUrl, 'Enter the start and end time')
  if (endTime! <= startTime!) fail(formUrl, 'The end time must be after the start time')
  const taken = await db.shift.findUnique({ where: { name: name! } })
  if (taken && taken.id !== editing) fail(formUrl, `A shift named ${name} already exists`)
  if (editing) await db.shift.update({ where: { id: editing }, data: { name: name!, startTime: startTime!, endTime: endTime! } })
  else await db.shift.create({ data: { name: name!, startTime: startTime!, endTime: endTime! } })
  done(withQ(self, 'saved=1'))
}

export async function deleteShift(form: FormData) {
  await requireUser(['ADMIN'])
  await db.shift.delete({ where: { id: uuid(form) } }) // people on it go back to the default hours
  done(withQ(back(form, '/admin/hrm/shifts'), 'saved=deleted'))
}

// Saves one person's pay for a month. The days and salary are worked out again here from attendance;
// only bonus, advance, deduction and note come from the form.
export async function savePayslip(form: FormData) {
  await requireUser(['ADMIN'])
  const self = back(form, '/admin/hrm/payroll')
  const sid = uuid(form, 'staffId')
  const month = s(form, 'month') ?? ''
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) fail(self, 'Pick a month')
  const person = await db.staff.findUniqueOrThrow({ where: { id: sid } })
  if (!person.salary) fail(self, `Set ${person.name}'s monthly salary in Employees first`)
  const [y, m] = month.split('-').map(Number)
  const days = await db.staffDay.findMany({ where: { staffId: sid, date: { gte: new Date(Date.UTC(y, m - 1, 1)), lt: new Date(Date.UTC(y, m, 1)) } }, select: { date: true, attendance: true } })
  const f = payFigures({ month, salary: person.salary!, days, holidays: await holidaySet(), today: day(0), joinDate: person.joinDate })
  const bonus = money(form, 'bonus'), advance = money(form, 'advance'), deduction = money(form, 'deduction')
  if ([bonus, advance, deduction].some(Number.isNaN)) fail(self, 'Bonus, advance and deduction are rupees, numbers only')
  const data = { salary: person.salary!, workingDays: f.workingDays, presentDays: f.presentDays, absentDays: f.absentDays, gross: f.gross, bonus, advance, deduction, net: netPay(f.gross, bonus, advance, deduction), note: s(form, 'note')?.slice(0, 200) ?? null }
  await db.payslip.upsert({ where: { staffId_month: { staffId: sid, month } }, create: { staffId: sid, month, ...data }, update: data })
  done(withQ(self, 'saved=1'))
}

export async function setPayslipPaid(form: FormData) {
  await requireUser(['ADMIN'])
  await db.payslip.update({ where: { id: uuid(form) }, data: { paidAt: s(form, 'paid') === 'yes' ? new Date() : null } })
  done(back(form, '/admin/hrm/payroll'))
}
