import Link from 'next/link'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { requireUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { fmtDay } from '@/lib/dates'
import { rupees } from '@/lib/labels'
import { FREE_LEAVE } from '@/lib/payroll'
import { PageHeader } from '@/components/ui'
import { PrintButton } from '@/app/print/PrintButton'

const MONTH = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })

// One saved payslip, ready to print or save as PDF. Admin only.
export default async function Slip({ params }: { params: Promise<{ id: string }> }) {
  await requireUser(['ADMIN'])
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) notFound()
  const slip = await db.payslip.findUnique({ where: { id }, include: { staff: true } })
  if (!slip) notFound()
  const [y, m] = slip.month.split('-').map(Number)
  const row = (k: string, v: string, bold = false) => <div className={`flex justify-between border-b border-line py-2 text-sm ${bold ? 'font-bold' : ''}`}><span>{k}</span><span>{v}</span></div>
  return (
    <>
      <PageHeader title="Payslip" crumb={<Link href={`/admin/hrm/payroll?m=${slip.month}`} className="hover:underline">Payroll</Link>} sub={`${slip.staff.name} · ${MONTH.format(new Date(Date.UTC(y, m - 1, 1)))}`}>
        <PrintButton />
      </PageHeader>
      <section className="card mx-auto w-full max-w-[560px] px-6 py-5">
        <h2 className="font-display text-lg font-semibold">Mukkani · Payslip</h2>
        <p className="mb-3 text-[13px] text-muted">{slip.staff.name}{slip.staff.employeeCode ? ` · ${slip.staff.employeeCode}` : ''}{slip.staff.designation ? ` · ${slip.staff.designation}` : ''} · {MONTH.format(new Date(Date.UTC(y, m - 1, 1)))}</p>
        {row('Monthly salary', rupees(slip.salary))}
        {row('Working days', String(slip.workingDays))}
        {row('Days present', String(slip.presentDays))}
        {row('Days absent', String(slip.absentDays))}
        {row('Paid leave (first 2 a month)', String(Math.min(slip.absentDays, FREE_LEAVE)))}
        {slip.absentDays > FREE_LEAVE && row('Days cut from pay', String(slip.absentDays - FREE_LEAVE))}
        {row('Salary by attendance', rupees(slip.gross), true)}
        {slip.bonus > 0 && row('Bonus', `+ ${rupees(slip.bonus)}`)}
        {slip.advance > 0 && row('Advance taken', `- ${rupees(slip.advance)}`)}
        {slip.deduction > 0 && row('Other deduction', `- ${rupees(slip.deduction)}`)}
        {row('Net pay', rupees(slip.net), true)}
        <p className="mt-3 text-[13px] text-muted">{slip.paidAt ? `Paid on ${fmtDay(slip.paidAt)}` : 'Not paid yet'}{slip.note ? ` · ${slip.note}` : ''}</p>
      </section>
    </>
  )
}
