import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { dayInput, fmtWeekday, isDay, parseDay } from '@/lib/dates'
import { rupees } from '@/lib/labels'
import { figures, period } from '@/lib/report'
import { Empty, PageHeader, Tabs, Tile, Tiles } from '@/components/ui'

// Every line behind the Income card on the admin overview. Only admin sees this.
export default async function IncomeDetails({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser(['ADMIN'])
  const sp = await searchParams
  const picked = isDay(sp.date) ? parseDay(sp.date) : null
  const base = picked ? period('day', picked) : period(sp.period === 'day' || sp.period === 'week' || sp.period === 'last' ? sp.period : 'month')
  const label = picked ? fmtWeekday(picked) : base.label
  const here = picked ? `date=${dayInput(picked)}` : `period=${base.kind}`
  const range = { gte: base.from, lt: base.to }
  // The same rows the overview adds up, so the totals always agree.
  const [f, received, spent] = await Promise.all([
    figures(base),
    db.incomeEntry.findMany({ where: { date: range }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] }),
    db.moneyEntry.findMany({ where: { date: range }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] }),
  ])
  return (
    <>
      <PageHeader title="Income details" crumb={<Link href={`/admin?${here}`} className="hover:text-brand">‹ Overview</Link>} sub={`${label} · Only admin sees this.`}>
        <Tabs items={[['day', 'Today'], ['week', 'This week'], ['month', 'This month'], ['last', 'Last month']].map(([k, l]) => ({ label: l, href: `/admin/income-details?period=${k}`, active: !picked && base.kind === k }))} />
        <Link href="/admin/income" className="btn-secondary btn-sm">Open Income page</Link>
      </PageHeader>
      <Tiles cols={4}>
        <Tile label="Income" value={rupees(f.income)} sub={f.incomeBy.map(([l, v]) => `${l} ${rupees(v)}`).join(' · ') || 'Nothing entered yet'} tone="leaf" />
        <Tile label="Money spent" value={rupees(f.spent)} sub={`Purchases ${rupees(f.purchases)} · expenses ${rupees(f.expenses)}`} tone="red" />
        <Tile label={f.profit < 0 ? 'Loss' : 'Profit'} value={rupees(Math.abs(f.profit))} sub="Income minus spent" tone={f.profit < 0 ? 'red' : 'leaf'} />
      </Tiles>
      <section className="card overflow-x-auto">
        <div className="px-5 py-4">
          <h2 className="font-display text-lg font-semibold">Money received · {rupees(f.income)}</h2>
          <p className="text-[13px] text-muted">Everything entered on the Income page. Add or change entries there.</p>
        </div>
        {received.length === 0 ? <Empty>No income entered in this period.</Empty> : (
          <table className="w-full">
            <thead><tr><th className="th">Date</th><th className="th">From</th><th className="th">For</th><th className="th">Account</th><th className="th text-right">Amount</th></tr></thead>
            <tbody>
              {received.map((r) => (
                <tr key={r.id}>
                  <td className="td whitespace-nowrap">{fmtWeekday(r.date)}</td>
                  <td className="td font-semibold">{r.receivedFrom ?? '—'}</td>
                  <td className="td">{r.item}</td>
                  <td className="td">{r.account}</td>
                  <td className="td text-right font-semibold">{rupees(r.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section className="card overflow-x-auto">
        <div className="px-5 py-4"><h2 className="font-display text-lg font-semibold">Money spent · {rupees(f.spent)}</h2></div>
        {spent.length === 0 ? <Empty>No purchase or expense in this period.</Empty> : (
          <table className="w-full">
            <thead><tr><th className="th">Date</th><th className="th">Type</th><th className="th">Item</th><th className="th">Category</th><th className="th">Account</th><th className="th text-right">Amount</th></tr></thead>
            <tbody>
              {spent.map((m) => (
                <tr key={m.id}>
                  <td className="td whitespace-nowrap">{fmtWeekday(m.date)}</td>
                  <td className="td">{m.type === 'PURCHASE' ? 'Purchase' : 'Expense'}</td>
                  <td className="td font-semibold">{m.item}{m.paidTo && <div className="text-xs font-normal text-muted">Paid to {m.paidTo}</div>}</td>
                  <td className="td">{m.category}</td>
                  <td className="td">{m.account ?? '—'}</td>
                  <td className="td text-right font-semibold">{rupees(m.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}
