import { requireUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { addDays, day, fmtWeekday } from '@/lib/dates'
import { Chip, Empty, PageHeader, Tabs, Tile, Tiles, Who } from '@/components/ui'

// Customers who finished a 26-box month: who they are, when the month started and ended, and whether the next month has started.
export default async function CompletedPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser(['SALES'])
  const sp = await searchParams
  const today = day(0)
  const range = sp.range === '90' ? 90 : sp.range === 'all' ? 0 : 30
  const pkgs = await db.package.findMany({
    where: { status: 'COMPLETED', ...(range ? { updatedAt: { gte: addDays(today, -range) } } : {}) },
    include: { lead: { include: { region: true } } },
    orderBy: { updatedAt: 'desc' },
  })
  const leadIds = [...new Set(pkgs.map((p) => p.leadId))]
  const [last, later] = await Promise.all([
    db.attendance.groupBy({ by: ['leadId'], where: { leadId: { in: leadIds }, status: 'DELIVERED' }, _max: { date: true } }),
    db.package.findMany({ where: { leadId: { in: leadIds }, status: { not: 'CANCELLED' } }, select: { leadId: true, number: true, status: true } }),
  ])
  const lastBox = new Map(last.map((l) => [l.leadId, l._max.date]))
  const nextStarted = (leadId: string, n: number) => later.some((l) => l.leadId === leadId && l.number > n)
  const continuing = pkgs.filter((p) => nextStarted(p.leadId, p.number)).length
  const tab = (label: string, r: string | null, on: boolean) => ({ label, href: r ? `/completed?range=${r}` : '/completed', active: on })
  return (
    <>
      <PageHeader title="Completed 26 days" crumb="Sales" sub="Customers who finished a full month of 26 boxes.">
        <Tabs items={[tab('Last 30 days', null, range === 30), tab('Last 90 days', '90', range === 90), tab('All', 'all', range === 0)]} />
      </PageHeader>
      <Tiles cols={3}>
        <Tile label="Completed" value={pkgs.length} sub={range ? `last ${range} days` : 'all time'} tone="leaf" />
        <Tile label="Started next month" value={continuing} sub="continuing" />
        <Tile label="Not started yet" value={pkgs.length - continuing} sub="ask them to continue" tone={pkgs.length - continuing ? 'warn' : 'muted'} />
      </Tiles>
      <section className="card overflow-x-auto">
        {pkgs.length === 0 ? <Empty>Nobody has completed 26 days in this time.</Empty> : (
          <table className="w-full">
            <thead><tr><th className="th">Customer</th><th className="th">Region</th><th className="th">Month</th><th className="th">Started</th><th className="th">Last box</th><th className="th">Next month</th></tr></thead>
            <tbody>
              {pkgs.map((p) => (
                <tr key={p.id}>
                  <td className="td"><Who name={p.lead.name} sub={p.lead.phone || 'no phone'} href={`/customers/${p.leadId}`} /></td>
                  <td className="td">{p.lead.region?.name ?? '—'}</td>
                  <td className="td">Month {p.number} · 26/26</td>
                  <td className="td whitespace-nowrap">{fmtWeekday(p.startDate)}</td>
                  <td className="td whitespace-nowrap">{lastBox.get(p.leadId) ? fmtWeekday(lastBox.get(p.leadId)) : '—'}</td>
                  <td className="td">{nextStarted(p.leadId, p.number) ? <Chip label="Started" tone="leaf" /> : <Chip label="Not yet" tone="warn" />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}
