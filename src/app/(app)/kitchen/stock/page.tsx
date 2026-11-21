import { requireUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { day, dayInput, fmtWeekday } from '@/lib/dates'
import { appSettings } from '@/lib/settings'
import { stockToday } from '@/lib/stock'
import { Callout, Chip, Empty, ErrorNote, PageHeader, Tabs, Tile, Tiles } from '@/components/ui'
import { addStockAction, dayMarkAction, deleteStockAction, saveFruitWeightsAction } from '../actions'
import { menuItems } from '@/lib/menu'
import { TaskButtons, type Task } from '@/components/TaskButtons'
import { DateField } from '@/components/DateField'
import { SubmitButton } from '@/components/SubmitButton'

// Record the fruit that comes in and see what is left at the end of each day.
export default async function StockPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser(['KITCHEN'])
  const sp = await searchParams
  const tab = sp.tab === 'week' ? 'week' : 'today'
  const today = day(0)
  const st = await appSettings()
  const [rows, entries, sheetBoxes, noStock, menu, weights] = await Promise.all([
    stockToday(today, st.fruits, st.lowStockKg),
    db.stockEntry.findMany({ where: { date: { gte: tab === 'week' ? day(-6) : today } }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] }),
    db.attendance.count({ where: { date: today, status: 'DELIVERED' } }),
    db.dayMark.findUnique({ where: { date_kind: { date: today, kind: 'NO_STOCK' } } }),
    db.menu.findUnique({ where: { date: today } }),
    db.fruitWeight.findMany({ where: { date: today } }),
  ])
  const items = menuItems(menu)
  const enteredToday = entries.some((e) => e.date.getTime() === today.getTime())
  const cameIn = rows.reduce((a, r) => a + r.cameIn, 0)
  const used = rows.reduce((a, r) => a + r.used, 0)
  const back = `/kitchen/stock${tab === 'week' ? '?tab=week' : ''}`
  const r1 = (n: number) => Math.round(n * 10) / 10
  const stockForm = (kind: 'IN' | 'USED') => (
    <form action={addStockAction} className="space-y-3.5">
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="kind" value={kind} />
      <div><label className="label">Fruit *</label><select name="fruit" className="input" required>{st.fruits.map((f) => <option key={f}>{f}</option>)}</select></div>
      <div><label className="label">Quantity (kg) *</label><input name="qtyKg" type="number" step="0.1" min="0" required inputMode="decimal" className="input" /></div>
      <div><label className="label">Date</label><DateField name="date" defaultValue={dayInput(today)} /></div>
      <div><label className="label">Note</label><input name="note" className="input" placeholder="For example: from Gandhi Market" /></div>
      <SubmitButton>Save</SubmitButton>
    </form>
  )
  const weightForm = (mode: 'grams' | 'excess') => items.length === 0 ? <Empty>Today&apos;s menu is not added yet. Add it in Daily menu first.</Empty> : (
    <form action={saveFruitWeightsAction} className="space-y-3">
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="count" value={items.length} />
      <input type="hidden" name="mode" value={mode} />
      {items.map((f, i) => {
        const w = weights.find((x) => x.fruit === f)
        return (
          <div key={f} className="grid grid-cols-[1fr_120px] items-center gap-3">
            <input type="hidden" name={`fruit_${i}`} value={f} />
            <span className="text-[15px] font-semibold">{f}</span>
            {mode === 'grams'
              ? <input name={`grams_${i}`} type="number" step="1" min="0" inputMode="numeric" placeholder="grams" className="input" defaultValue={w?.boxGrams ?? ''} aria-label={`${f} one box weight in grams`} />
              : <input name={`excess_${i}`} type="number" step="0.1" min="0" inputMode="decimal" placeholder="kg" className="input" defaultValue={w?.excessKg ?? ''} aria-label={`${f} excess in kg`} />}
          </div>
        )
      })}
      <SubmitButton>Save</SubmitButton>
    </form>
  )
  const filled = (k: 'boxGrams' | 'excessKg') => weights.filter((w) => w[k] != null).length
  const tasks: Task[] = [
    { id: 'in', label: 'Fruit came in', hint: 'Add what arrived', badge: cameIn ? `${r1(cameIn)} kg today` : undefined, panel: stockForm('IN') },
    { id: 'used', label: 'Cut for boxes', hint: 'Add what was cut', badge: used ? `${r1(used)} kg today` : undefined, panel: stockForm('USED') },
    { id: 'grams', label: '1 box weight', hint: 'Grams for one box', badge: items.length ? `${filled('boxGrams')} of ${items.length}` : undefined, panel: weightForm('grams') },
    { id: 'excess', label: 'Excess', hint: 'Extra fruit left (kg)', badge: items.length ? `${filled('excessKg')} of ${items.length}` : undefined, panel: weightForm('excess') },
    { id: 'waste', label: 'Wastage', hint: 'Open the wastage page', href: '/kitchen/wastage' },
  ]
  return (
    <>
      <PageHeader title="Fruit stock" crumb="Stock" sub="Record the fruit that comes in and see what is left at the end of each day.">
        <Tabs items={[{ label: 'Today', href: '/kitchen/stock', active: tab === 'today' }, { label: 'This week', href: '/kitchen/stock?tab=week', active: tab === 'week' }]} />
      </PageHeader>
      <ErrorNote error={sp.error} />
      {enteredToday ? <Callout>Stock for today is entered.</Callout> : noStock ? (
        <form action={dayMarkAction} className="flex flex-wrap items-center gap-3 rounded-[10px] bg-leaf-soft px-4 py-3 text-[13px] font-medium text-leaf">
          <input type="hidden" name="kind" value="NO_STOCK" /><input type="hidden" name="undo" value="1" />
          <span className="flex-1">Marked for today: no stock came in.</span>
          <button className="text-xs font-semibold text-muted underline">Undo</button>
        </form>
      ) : (
        <form action={dayMarkAction} className="flex flex-wrap items-center gap-3 rounded-[10px] bg-tur-soft px-4 py-3 text-[13px] font-medium">
          <input type="hidden" name="kind" value="NO_STOCK" />
          <span className="flex-1">Stock for today is not entered yet. Tap Fruit came in, or if no fruit came in today, tap this button.</span>
          <button className="btn btn-sm">No stock came in today</button>
        </form>
      )}
      <TaskButtons tasks={tasks} defaultId={sp.error ? 'in' : undefined} />
      <Tiles cols={4}>
        <Tile label="Fruits in stock" value={rows.filter((r) => r.left > 0).length} sub="items tracked" />
        <Tile label="Low stock" value={rows.filter((r) => r.low).length} sub={`under ${st.lowStockKg} kg · order before tomorrow`} tone="red" />
        <Tile label="Came in today" value={`${r1(cameIn)} kg`} tone="leaf" />
        <Tile label="Used today" value={`${r1(used)} kg`} sub={sheetBoxes ? `cut for ${sheetBoxes} boxes` : undefined} />
      </Tiles>
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <section className="card overflow-x-auto">
            <div className="px-5 py-4">
              <h2 className="font-display text-lg font-semibold">Stock today · {fmtWeekday(today)}</h2>
              <p className="text-[13px] text-muted">Left = opening + came in - used - wastage (kg)</p>
            </div>
            <table className="w-full">
              <thead><tr><th className="th">Fruit</th><th className="th">Opening</th><th className="th">Came in</th><th className="th">Used</th><th className="th">Wastage</th><th className="th">Left</th><th className="th">Status</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.fruit} className={r.low ? 'bg-red-soft/60' : ''}>
                    <td className="td font-semibold">{r.fruit}</td><td className="td">{r.opening}</td><td className="td">{r.cameIn ? `+${r.cameIn}` : '–'}</td><td className="td">{r.used || '–'}</td><td className="td">{r.wastage || '–'}</td><td className="td font-bold">{r.left}</td>
                    <td className="td">{r.low ? <Chip label="Low" tone="red" /> : <Chip label="OK" tone="leaf" />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="card overflow-x-auto">
            <div className="px-5 py-4"><h2 className="font-display text-lg font-semibold">Entries {tab === 'week' ? 'this week' : 'today'}</h2></div>
            {entries.length === 0 ? <Empty>No entries yet.</Empty> : (
              <table className="w-full">
                <thead><tr><th className="th">Date</th><th className="th">Fruit</th><th className="th">Type</th><th className="th">Kg</th><th className="th">Note</th><th className="th"></th></tr></thead>
                <tbody>
                  {entries.map((e) => (
                    <tr key={e.id}>
                      <td className="td">{fmtWeekday(e.date)}</td><td className="td font-semibold">{e.fruit}</td>
                      <td className="td">{e.kind === 'IN' ? <Chip label="Came in" tone="leaf" /> : <Chip label="Used" tone="sky" />}</td>
                      <td className="td">{e.qtyKg}</td><td className="td text-muted">{e.note ?? '—'}</td>
                      <td className="td">
                        <form action={deleteStockAction}><input type="hidden" name="id" value={e.id} /><input type="hidden" name="back" value={back} /><button className="text-[13px] font-semibold text-red">Remove</button></form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
        <div className="space-y-4">
          <Callout tone="brand">Prices and bills are added by admin in Purchase + expenses. The kitchen enters only quantities.</Callout>
        </div>
      </div>
    </>
  )
}
