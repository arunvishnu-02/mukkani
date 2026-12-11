import Link from 'next/link'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { requireUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { addDays, day, fmtDay, keyOf } from '@/lib/dates'
import { rupees } from '@/lib/labels'
import { holidaySet } from '@/lib/queries'
import { lateNow } from '@/lib/hrm'
import { lateMinutes, minutesText, shiftStart } from '@/lib/late'
import { FREE_LEAVE, monthDays, payFigures } from '@/lib/payroll'
import { Callout, Card, Chip, Empty, PageHeader, Tile, Tiles } from '@/components/ui'

const MONTH = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const KIND: Record<string, string> = { KITCHEN: 'Kitchen', DELIVERY: 'Delivery', OFFICE: 'Office / Admin / Sales' }
const WEEKDAY = new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' })

// HRM › one employee: every detail, warnings, pay for every month, and the month's attendance day by day. Admin only.
export default async function EmployeeProfile({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser(['ADMIN'])
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) notFound()
  const sp = await searchParams
  const s = await db.staff.findUnique({ where: { id }, include: { shift: true, shiftTwo: true } })
  if (!s) notFound()
  const today = day(0)
  const thisMonth = keyOf(today).slice(0, 7)
  const picked = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.m ?? '') ? sp.m! : thisMonth
  const [days, slips, hol, late] = await Promise.all([
    db.staffDay.findMany({ where: { staffId: id }, orderBy: { date: 'asc' } }),
    db.payslip.findMany({ where: { staffId: id } }),
    holidaySet(),
    lateNow(),
  ])
  const start = shiftStart(s)
  const lateNowMe = late.find((l) => l.id === id)

  // Every month from the first record (joining, first attendance or first payslip) up to this month, newest first.
  const firsts = [s.joinDate ? keyOf(s.joinDate).slice(0, 7) : null, days[0] ? keyOf(days[0].date).slice(0, 7) : null, ...slips.map((p) => p.month)].filter((x): x is string => !!x).sort()
  const months: string[] = []
  for (let [y, m] = (firsts[0] ?? thisMonth).split('-').map(Number); `${y}-${String(m).padStart(2, '0')}` <= thisMonth && months.length < 36; m === 12 ? ((y += 1), (m = 1)) : (m += 1)) months.push(`${y}-${String(m).padStart(2, '0')}`)
  months.reverse()

  const row = (month: string) => {
    const md = days.filter((d) => keyOf(d.date).startsWith(month))
    const f = s.salary ? payFigures({ month, salary: s.salary, days: md, holidays: hol, today, joinDate: s.joinDate }) : null
    const lateDays = md.filter((d) => d.attendance !== 'ABSENT' && lateMinutes(start, d.inTime) > 0).length
    return { month, f, lateDays, slip: slips.find((p) => p.month === month) ?? null }
  }
  const table = months.map(row)
  const cur = row(thisMonth)

  // Warnings
  const warn: string[] = []
  if (lateNowMe) warn.push(lateNowMe.kind === 'late' ? `Late today: came in at ${lateNowMe.inTime}, ${minutesText(lateNowMe.minutes)} after the shift start (${lateNowMe.start}).` : `Not in yet today: the shift started at ${lateNowMe.start}, ${minutesText(lateNowMe.minutes)} ago.`)
  if (cur.lateDays > 0) warn.push(`Late ${cur.lateDays} day${cur.lateDays > 1 ? 's' : ''} this month.`)
  if (cur.f && cur.f.absentDays > FREE_LEAVE) warn.push(`${cur.f.absentDays} absent days this month: ${cur.f.cutDays} will be cut from pay (the first ${FREE_LEAVE} are paid leave).`)
  if (cur.f && cur.f.missingDays > 0) warn.push(`${cur.f.missingDays} working day${cur.f.missingDays > 1 ? 's' : ''} this month with no attendance entry.`)
  for (const r of table.filter((x) => x.month < thisMonth)) {
    if (r.f && r.f.presentDays > 0 && !r.slip) warn.push(`${MONTH.format(new Date(`${r.month}-01T00:00:00Z`))}: pay not saved yet.`)
    else if (r.slip && !r.slip.paidAt) warn.push(`${MONTH.format(new Date(`${r.month}-01T00:00:00Z`))}: payslip saved but not marked paid.`)
  }
  if (!s.salary) warn.push('No monthly salary set. Edit the employee to add it.')
  if (!s.cardUid) warn.push('No RFID card assigned.')
  if (!s.active) warn.push('This person is removed from the list.')

  // Attendance of the picked month
  const [py, pm] = picked.split('-').map(Number)
  const prev = keyOf(new Date(Date.UTC(py, pm - 2, 1))).slice(0, 7)
  const next = keyOf(new Date(Date.UTC(py, pm, 1))).slice(0, 7)
  const pd = days.filter((d) => keyOf(d.date).startsWith(picked))
  const dayOf = new Map(pd.map((d) => [keyOf(d.date), d]))
  const self = `/admin/hrm/${id}`
  const total = table.reduce((a, r) => a + (r.slip?.net ?? 0), 0)
  const detail = (k: string, v: React.ReactNode) => <div className="flex justify-between gap-4 border-b border-line py-2 text-sm"><span className="text-muted">{k}</span><span className="text-right font-medium">{v || '–'}</span></div>
  return (
    <>
      <PageHeader title={s.name} crumb={<Link href="/admin/hrm" className="hover:underline">Employees</Link>} sub={`${s.designation ?? KIND[s.kind]}${s.employeeCode ? ` · ${s.employeeCode}` : ''}${s.joinDate ? ` · joined ${fmtDay(s.joinDate)}` : ''}`}>
        <Link href={`/admin/hrm?edit=${id}`} className="btn">Edit employee</Link>
      </PageHeader>
      {warn.length > 0 && (
        <div className="space-y-2">{warn.map((w) => <Callout key={w} tone="warn">{w}</Callout>)}</div>
      )}
      <Tiles cols={4}>
        <Tile label="Monthly salary" value={s.salary ? rupees(s.salary) : 'not set'} sub={KIND[s.kind]} tone="brand" />
        <Tile label="This month" value={cur.f ? rupees(cur.f.gross) : '–'} sub={cur.f ? `${cur.f.presentDays} present · ${cur.f.absentDays} absent` : 'by attendance'} tone="leaf" />
        <Tile label="Late this month" value={cur.lateDays} sub={start ? `shift starts ${start}, ${LATE_TEXT}` : 'no shift time'} tone={cur.lateDays ? 'warn' : 'muted'} />
        <Tile label="Paid so far (saved)" value={rupees(table.filter((r) => r.slip?.paidAt).reduce((a, r) => a + r.slip!.net, 0))} sub={`${table.filter((r) => r.slip?.paidAt).length === 1 ? '1 month' : `${table.filter((r) => r.slip?.paidAt).length} months`}`} tone="sky" />
      </Tiles>
      <section className="card overflow-x-auto">
        <div className="px-5 py-4"><h2 className="font-display text-lg font-semibold">Pay, month by month</h2><p className="text-[13px] text-muted">Salary ÷ working days × (present + paid leave). Saved and paid months are marked. Total net saved: {rupees(total)}.</p></div>
        {table.length === 0 || !s.salary ? <Empty>{s.salary ? 'No months yet.' : 'Set the monthly salary to see pay.'}</Empty> : (
          <table className="w-full text-left text-[13px]">
            <thead><tr><th className="th">Month</th><th className="th">Present</th><th className="th">Absent</th><th className="th">Late</th><th className="th">Not entered</th><th className="th">By attendance</th><th className="th">Net (saved)</th><th className="th"></th></tr></thead>
            <tbody>
              {table.map((r) => (
                <tr key={r.month} className="border-t border-line">
                  <td className="td font-semibold whitespace-nowrap"><Link href={`${self}?m=${r.month}`} className="hover:underline">{MONTH.format(new Date(`${r.month}-01T00:00:00Z`))}</Link></td>
                  <td className="td text-leaf">{r.f!.presentDays}/{r.f!.workingDays}</td>
                  <td className="td text-warn">{r.f!.absentDays ? `${r.f!.absentDays}${r.f!.cutDays ? ` (${r.f!.cutDays} cut)` : ''}` : '–'}</td>
                  <td className={`td ${r.lateDays ? 'font-semibold text-warn' : 'text-muted'}`}>{r.lateDays || '–'}</td>
                  <td className={`td ${r.f!.missingDays ? 'font-semibold text-red' : 'text-muted'}`}>{r.f!.missingDays || '–'}</td>
                  <td className="td font-semibold">{rupees(r.f!.gross)}</td>
                  <td className="td">{r.slip ? rupees(r.slip.net) : <span className="text-muted">not saved</span>}</td>
                  <td className="td whitespace-nowrap">{r.slip ? <>{r.slip.paidAt ? <Chip label="Paid" tone="leaf" /> : <Chip label="Not paid" tone="muted" />} <Link href={`/admin/hrm/payroll/slip/${r.slip.id}`} className="text-xs font-semibold text-brand">Payslip</Link></> : <Link href={`/admin/hrm/payroll?m=${r.month}`} className="text-xs font-semibold text-brand">Open payroll</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <Card title="Details">
        <div className="grid gap-x-10 md:grid-cols-2">
        {detail('Work', KIND[s.kind])}
        {detail('Job title', s.designation)}
        {detail('Employee code', s.employeeCode)}
        {detail('Phone', s.phone)}
        {detail('Date of birth', s.dob ? fmtDay(s.dob) : null)}
        {detail('Joined', s.joinDate ? fmtDay(s.joinDate) : null)}
        {detail('Address', s.address)}
        {detail('Emergency contact', [s.emergencyName, s.emergencyPhone].filter(Boolean).join(' · '))}
        {detail('Bank or UPI', s.bankDetails)}
        {detail('Shift', s.shift ? `${s.shift.name} ${s.shift.startTime}-${s.shift.endTime}` : <span className="text-muted">default hours</span>)}
        {s.shiftTwo && detail('Second shift', `${s.shiftTwo.name} ${s.shiftTwo.startTime}-${s.shiftTwo.endTime}`)}
        {detail('RFID card', s.cardUid ? <Chip label="has card" tone="leaf" /> : <Chip label="no card" tone="muted" />)}
        {detail('Notes', s.notes)}
        </div>
      </Card>
      <section className="card overflow-x-auto">
        <div className="flex flex-wrap items-center gap-3 px-5 py-4">
          <div className="min-w-0 flex-1"><h2 className="font-display text-lg font-semibold">Attendance · {MONTH.format(new Date(`${picked}-01T00:00:00Z`))}</h2><p className="text-[13px] text-muted">Each day: present or absent, the IN and OUT times, and how late.</p></div>
          <div className="flex gap-2"><Link href={`${self}?m=${prev}`} className="btn-secondary btn-sm">Previous</Link><Link href={self} className="btn-secondary btn-sm">This month</Link><Link href={`${self}?m=${next}`} className="btn-secondary btn-sm">Next</Link></div>
        </div>
        <table className="w-full text-left text-[13px]">
          <thead><tr><th className="th">Date</th><th className="th">Status</th><th className="th">IN</th><th className="th">OUT</th><th className="th">Second shift</th><th className="th">Late</th><th className="th">Remarks</th></tr></thead>
          <tbody>
            {monthDays(picked).map((d) => {
              const k = keyOf(d)
              const r = dayOf.get(k)
              const off = d.getUTCDay() === 0 || hol.has(k)
              if (off && !r) return <tr key={k} className="border-t border-line bg-s2 text-muted"><td className="td">{fmtDay(d)} · {WEEKDAY.format(d)}</td><td className="td" colSpan={6}>{d.getUTCDay() === 0 ? 'Sunday' : 'Holiday'}</td></tr>
              if (d > today && !r) return null
              const lm = r && r.attendance !== 'ABSENT' ? lateMinutes(start, r.inTime) : 0
              return (
                <tr key={k} className="border-t border-line">
                  <td className="td whitespace-nowrap">{fmtDay(d)} · {WEEKDAY.format(addDays(d, 0))}</td>
                  <td className="td">{!r ? <Chip label="not entered" tone="red" /> : r.attendance === 'ABSENT' ? <Chip label="Absent" tone="warn" /> : <Chip label="Present" tone="leaf" />}</td>
                  <td className="td">{r?.inTime ?? '–'}</td>
                  <td className="td">{r?.outTime ?? '–'}</td>
                  <td className="td">{r?.inTime2 ? `${r.inTime2} – ${r.outTime2 ?? '…'}` : '–'}</td>
                  <td className={`td ${lm ? 'font-semibold text-warn' : 'text-muted'}`}>{lm ? minutesText(lm) : '–'}</td>
                  <td className="td text-muted">{r?.remarks ?? ''}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>
    </>
  )
}

const LATE_TEXT = '10 min grace'
