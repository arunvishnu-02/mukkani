import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { day, keyOf } from '@/lib/dates'
import { rupees } from '@/lib/labels'
import { holidaySet } from '@/lib/queries'
import { netPay, payFigures } from '@/lib/payroll'
import { Callout, Chip, Empty, ErrorNote, PageHeader, Tile, Tiles } from '@/components/ui'
import { savePayslip, setPayslipPaid } from '../actions'

const MONTH = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })

// HRM › Payroll: one month's salary for everyone, worked out from the attendance (RFID taps and the daily entries).
// Monthly salary / working days (Mon to Sat, no holidays) x days present. Admin adds bonus, advance or deduction, saves, then marks paid.
export default async function Payroll({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser(['ADMIN'])
  const sp = await searchParams
  const today = day(0)
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.m ?? '') ? sp.m! : keyOf(today).slice(0, 7)
  const [y, m] = month.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1, 1))
  const prev = keyOf(new Date(Date.UTC(y, m - 2, 1))).slice(0, 7)
  const next = keyOf(new Date(Date.UTC(y, m, 1))).slice(0, 7)
  const [staff, days, slips, hol] = await Promise.all([
    db.staff.findMany({ where: { active: true }, orderBy: [{ kind: 'asc' }, { name: 'asc' }] }),
    db.staffDay.findMany({ where: { date: { gte: first, lt: new Date(Date.UTC(y, m, 1)) } }, select: { staffId: true, date: true, attendance: true } }),
    db.payslip.findMany({ where: { month } }),
    holidaySet(),
  ])
  const self = `/admin/hrm/payroll?m=${month}`
  const rows = staff.map((s) => {
    const f = s.salary ? payFigures({ month, salary: s.salary, days: days.filter((d) => d.staffId === s.id), holidays: hol, today, joinDate: s.joinDate }) : null
    const slip = slips.find((x) => x.staffId === s.id) ?? null
    return { s, f, slip }
  })
  const withSalary = rows.filter((r) => r.f)
  const gross = withSalary.reduce((a, r) => a + r.f!.gross, 0)
  const net = withSalary.reduce((a, r) => a + (r.slip ? r.slip.net : netPay(r.f!.gross, 0, 0, 0)), 0)
  const paid = rows.filter((r) => r.slip?.paidAt).reduce((a, r) => a + r.slip!.net, 0)
  const noSalary = rows.filter((r) => !r.f).length
  const missing = withSalary.reduce((a, r) => a + r.f!.missingDays, 0)
  return (
    <>
      <PageHeader title="Payroll" crumb="HRM" sub={`${MONTH.format(first)} · monthly salary worked out from attendance`}>
        <div className="flex flex-wrap gap-2">
          <Link href={`/admin/hrm/payroll?m=${prev}`} className="btn-secondary btn-sm">Previous</Link>
          <Link href="/admin/hrm/payroll" className="btn-secondary btn-sm">This month</Link>
          <Link href={`/admin/hrm/payroll?m=${next}`} className="btn-secondary btn-sm">Next</Link>
        </div>
      </PageHeader>
      <ErrorNote error={sp.error} />
      {sp.saved && <Callout tone="leaf">Saved.</Callout>}
      <Tiles cols={4}>
        <Tile label="Salary by attendance" value={rupees(gross)} sub="before bonus and cuts" tone="brand" />
        <Tile label="To pay (net)" value={rupees(net)} sub="after bonus, advance and cuts" tone="leaf" />
        <Tile label="Paid" value={rupees(paid)} sub={`${rows.filter((r) => r.slip?.paidAt).length} people`} tone="sky" />
        <Tile label="Days not entered" value={missing} sub="not paid until entered" tone={missing ? 'red' : 'muted'} />
      </Tiles>
      {missing > 0 && <Callout tone="warn">Some working days have no attendance entry. They are not counted as present. Enter them in Attendance, or pay is short.</Callout>}
      {noSalary > 0 && <Callout tone="warn">{noSalary} employee{noSalary > 1 ? 's have' : ' has'} no monthly salary set. Open Employees › Edit and enter it.</Callout>}
      <section className="card overflow-x-auto">
        {rows.length === 0 ? <Empty>No employees yet.</Empty> : (
          <table className="w-full text-left text-[13px]">
            <thead><tr><th className="th">Employee</th><th className="th">Salary</th><th className="th">Working</th><th className="th">Present</th><th className="th">Absent</th><th className="th">Not entered</th><th className="th">By attendance</th><th className="th">Bonus</th><th className="th">Advance</th><th className="th">Other cut</th><th className="th">Net</th><th className="th"></th></tr></thead>
            <tbody>
              {rows.map(({ s, f, slip }) => {
                const fid = `slip-${s.id}`
                return (
                  <tr key={s.id} className="border-t border-line align-top">
                    <td className="td font-semibold whitespace-nowrap">{s.name}<div className="text-xs font-normal text-muted">{s.designation ?? s.kind.toLowerCase()}</div></td>
                    {f ? (
                      <>
                        <td className="td">{rupees(s.salary!)}</td>
                        <td className="td">{f.workingDays}</td>
                        <td className="td font-semibold text-leaf">{f.presentDays}</td>
                        <td className="td text-warn">{f.absentDays ? `${f.absentDays}${f.cutDays ? ` (${f.cutDays} cut)` : ''}` : '–'}</td>
                        <td className={`td ${f.missingDays ? 'font-semibold text-red' : 'text-muted'}`}>{f.missingDays || '–'}</td>
                        <td className="td font-semibold">{rupees(f.gross)}</td>
                        <td className="td"><input form={fid} name="bonus" inputMode="numeric" defaultValue={slip?.bonus || ''} className="input w-20 py-1" aria-label={`Bonus for ${s.name}`} /></td>
                        <td className="td"><input form={fid} name="advance" inputMode="numeric" defaultValue={slip?.advance || ''} className="input w-20 py-1" aria-label={`Advance for ${s.name}`} /></td>
                        <td className="td"><input form={fid} name="deduction" inputMode="numeric" defaultValue={slip?.deduction || ''} className="input w-20 py-1" aria-label={`Other cut for ${s.name}`} /></td>
                        <td className="td font-semibold whitespace-nowrap">{slip ? rupees(slip.net) : <span className="text-muted">{rupees(netPay(f.gross, 0, 0, 0))} · not saved</span>}</td>
                        <td className="td whitespace-nowrap">
                          <form id={fid} action={savePayslip} className="flex items-center gap-2">
                            <input type="hidden" name="staffId" value={s.id} /><input type="hidden" name="month" value={month} /><input type="hidden" name="back" value={self} />
                            <button className="btn-secondary btn-sm">Save</button>
                          </form>
                          {slip && (
                            <div className="mt-1.5 flex items-center gap-2">
                              {slip.paidAt ? <Chip label="Paid" tone="leaf" /> : <Chip label="Not paid" tone="muted" />}
                              <form action={setPayslipPaid}><input type="hidden" name="id" value={slip.id} /><input type="hidden" name="back" value={self} />{slip.paidAt ? <button name="paid" value="no" className="text-xs font-semibold text-muted hover:text-red">Undo</button> : <button name="paid" value="yes" className="text-xs font-semibold text-brand">Mark paid</button>}</form>
                              <Link href={`/admin/hrm/payroll/slip/${slip.id}`} className="text-xs font-semibold text-brand">Payslip</Link>
                            </div>
                          )}
                        </td>
                      </>
                    ) : <td className="td text-muted" colSpan={11}>No monthly salary set</td>}
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>
      <Callout tone="sky">Pay = monthly salary ÷ working days (Monday to Saturday, no holidays) × (days present + paid leave). Every Sunday is a leave day. The first 2 absent days a month are paid; each absent day after that is cut. Press Save on a row to keep that month&apos;s figures, then Mark paid when the money is sent. Late marks, half days and overtime are not counted yet.</Callout>
    </>
  )
}
