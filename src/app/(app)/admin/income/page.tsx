import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { addDays, day, dayInput, fmtWeekday } from '@/lib/dates'
import { rupees } from '@/lib/labels'
import { period } from '@/lib/report'
import { appSettings } from '@/lib/settings'
import { Drawer, Empty, ErrorNote, PageHeader, Tabs, Tile, Tiles } from '@/components/ui'
import { BulkBar, RowCheck, SelectAll } from '@/components/Bulk'
import { DateField } from '@/components/DateField'
import { deleteIncomeEntries, saveIncomeEntry } from '../actions'

// Money that came in, added by hand. Only admin sees this.
export default async function Income({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser(['ADMIN'])
  const sp = await searchParams
  const p = period(sp.period === 'week' || sp.period === 'last' ? sp.period : 'month')
  const accounts = (await appSettings()).incomeAccounts
  const entries = await db.incomeEntry.findMany({ where: { date: { gte: p.from, lt: p.to } }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] })
  const total = entries.reduce((a, e) => a + e.amount, 0)
  const names = [...new Set([...accounts, ...entries.map((e) => e.account)])]
  const per = (a: string) => entries.filter((e) => e.account === a).reduce((x, e) => x + e.amount, 0)
  const qs = (o: Record<string, string | null>) => {
    const u = new URLSearchParams()
    for (const [k, v] of Object.entries({ period: sp.period ?? null, ...o })) if (v) u.set(k, v)
    const s = u.toString()
    return `/admin/income${s ? `?${s}` : ''}`
  }
  const back = qs({})
  const edit = sp.edit ? await db.incomeEntry.findUnique({ where: { id: sp.edit } }) : null
  const open = sp.add === '1' || !!edit
  const self = edit ? qs({ edit: edit.id }) : qs({ add: '1' })
  return (
    <>
      <PageHeader title="Income" crumb="Business" sub="Money that came in, added by hand. Only admin sees this.">
        <Tabs items={[{ label: 'This month', href: qs({ period: null }), active: p.kind === 'month' }, { label: 'This week', href: qs({ period: 'week' }), active: p.kind === 'week' }, { label: 'Last month', href: qs({ period: 'last' }), active: p.kind === 'last' }]} />
        <Link href={qs({ add: '1' })} className="btn">Add income</Link>
      </PageHeader>
      <ErrorNote error={open ? undefined : sp.error} />
      <Tiles cols={4}>
        <Tile label="Total income" value={rupees(total)} sub={p.label} tone="leaf" />
        {names.slice(0, 3).map((a) => <Tile key={a} label={a} value={rupees(per(a))} sub={p.label} />)}
      </Tiles>
      <section className="card overflow-x-auto">
        <div className="px-5 py-4"><h2 className="font-display text-lg font-semibold">Entries · {p.label}</h2></div>
        {entries.length === 0 ? <Empty>No income yet. Tap Add income to record money that came in.</Empty> : (
          <table className="w-full">
            <thead><tr><th className="th w-10"><SelectAll formId="bulk-income" /></th><th className="th">Date</th><th className="th">For</th><th className="th">From</th><th className="th">Account</th><th className="th text-right">Amount</th><th className="th"></th></tr></thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td className="td"><RowCheck formId="bulk-income" id={e.id} /></td>
                  <td className="td whitespace-nowrap">{fmtWeekday(e.date)}</td>
                  <td className="td font-semibold">{e.item}</td>
                  <td className="td">{e.receivedFrom ?? '—'}</td>
                  <td className="td">{e.account}</td>
                  <td className="td text-right font-semibold">{rupees(e.amount)}</td>
                  <td className="td"><Link href={qs({ edit: e.id })} className="btn-secondary btn-sm">Edit</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <BulkBar formId="bulk-income" action={deleteIncomeEntries} confirmText="Delete {n} income entries? This cannot be undone." />
      {open && (
        <Drawer title={edit ? 'Edit income' : 'Add income'} sub="Money that came into one of your accounts" close={back}>
          <form action={saveIncomeEntry} className="space-y-3.5">
            <input type="hidden" name="id" value={edit?.id ?? ''} />
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="self" value={self} />
            <ErrorNote error={sp.error} />
            <div><label className="label">Account *</label><select name="account" required className="input" defaultValue={edit?.account ?? accounts[0]}>{[...new Set([...accounts, ...(edit?.account ? [edit.account] : [])])].map((a) => <option key={a}>{a}</option>)}</select></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label">Date *</label><DateField name="date" required defaultValue={dayInput(edit?.date ?? day(0))} max={dayInput(addDays(day(0), 1))} /></div>
              <div><label className="label">Amount (Rs) *</label><input name="amount" type="number" min="1" step="1" required className="input" defaultValue={edit?.amount} /></div>
            </div>
            <div><label className="label">For *</label><input name="item" required className="input" defaultValue={edit?.item} placeholder="For example: Monthly pack, Trial box" /></div>
            <div><label className="label">Received from</label><input name="receivedFrom" className="input" defaultValue={edit?.receivedFrom ?? ''} placeholder="Customer name" /></div>
            <div className="flex gap-2.5 pt-1"><Link href={back} className="btn-secondary flex-1">Cancel</Link><button className="btn flex-1">Save</button></div>
          </form>
        </Drawer>
      )}
    </>
  )
}
