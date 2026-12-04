import { networkInterfaces } from 'node:os'
import { headers } from 'next/headers'
import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { addDays, day } from '@/lib/dates'
import { KEY_SETTING, readerState, rfidLive } from '@/lib/rfid'
import { hms, workedTimes } from '@/lib/rfid-rules'
import { Callout, Card, Chip, Drawer, Empty, ErrorNote, PageHeader } from '@/components/ui'
import { DeviceKey } from './DeviceKey'
import { ReaderConnect } from './ReaderConnect'
import { ReaderSignal } from './ReaderSignal'
import { ReaderWifi } from './ReaderWifi'
import { assignCard, deleteTaps, removeCard, setRfidMode } from './actions'
import { BulkBar, RowCheck, SelectAll } from '@/components/Bulk'

const when = (d: Date) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(d)

// RFID reader: device key, test or live mode, which card belongs to whom, and the latest taps. Admin only.
export default async function RfidPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser(['ADMIN'])
  const sp = await searchParams
  const [live, key, staff, taps, strange] = await Promise.all([
    rfidLive(),
    db.setting.findUnique({ where: { key: KEY_SETTING } }),
    db.staff.findMany({ where: { active: true }, orderBy: { name: 'asc' } }),
    db.rfidScan.findMany({ orderBy: { at: 'desc' }, take: 30 }),
    db.rfidScan.findMany({ where: { staffId: null, at: { gte: addDays(day(0), -7) } }, orderBy: { at: 'desc' }, distinct: ['uid'], take: 20 }),
  ])
  const reader = await readerState()
  // The address the reader should send taps to. On this computer's own test copy, localhost means nothing to the reader, so use the computer's Wi-Fi address.
  const head = await headers()
  const host = head.get('host') ?? 'localhost'
  const lan = Object.entries(networkInterfaces()).flatMap(([name, list]) => (list ?? []).filter((i) => i.family === 'IPv4' && !i.internal).map((i) => ({ name, address: i.address }))).sort((a, b) => Number(b.name === 'en0') - Number(a.name === 'en0'))[0]?.address
  const site = `${head.get('x-forwarded-proto') ?? 'http'}://${/^(localhost|127\.0\.0\.1)(:|$)/.test(host) && lan ? `${lan}${host.includes(':') ? `:${host.split(':')[1]}` : ''}` : host}/api/rfid`
  const names = new Map((await db.staff.findMany({ select: { id: true, name: true } })).map((s) => [s.id, s.name]))
  // Hours come from all of those people's taps since the oldest day listed, not only the 30 shown.
  const oldest = taps.at(-1)?.at
  const worked = workedTimes(
    oldest
      ? await db.rfidScan.findMany({ where: { staffId: { in: [...new Set(taps.flatMap((t) => (t.staffId ? [t.staffId] : [])))] }, field: { not: null }, at: { gte: new Date(oldest.getTime() - 86_400_000) } } })
      : [],
  )
  const used = new Set(staff.map((s) => s.cardUid))
  const unknown = strange.filter((s) => !used.has(s.uid))
  const withCard = staff.filter((s) => s.cardUid)
  return (
    <>
      <PageHeader title="RFID cards" crumb="Business" sub="Staff tap a card to record in and out time. Only admin sees this.">
        <Link href="/admin/staff?add=1" className="btn btn-sm">Add new employee</Link>
        <Link href="/admin/rfid?wifi=1" className="btn-secondary btn-sm">Reader Wi-Fi</Link>
        <Link href="/admin/rfid" className="btn-secondary btn-sm">Refresh</Link>
      </PageHeader>
      <ErrorNote error={sp.error} />
      <ReaderSignal first={reader} />
      <Callout tone={live ? 'leaf' : 'warn'}>{live ? 'LIVE: taps fill the in and out time in Staff attendance.' : 'TEST MODE: taps are listed below only. Staff attendance is not changed.'}</Callout>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="1. Reader" sub={key ? 'A device key is set.' : 'Create a key, then put it in the reader code.'}>
          <DeviceKey has={!!key} />
          <ReaderConnect site={site} reader={reader.ip ?? ''} />
          <form action={setRfidMode} className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <input type="hidden" name="mode" value={live ? 'test' : 'live'} />
            <span className="flex-1 text-[13px]">{live ? 'Go back to testing without changing attendance.' : 'Turn on after testing, so taps are saved to attendance.'}</span>
            <button className="btn-secondary btn-sm">{live ? 'Switch to test mode' : 'Switch to live'}</button>
          </form>
        </Card>
        <Card title="2. Give cards to staff" sub="Tap a new card on the reader, press Refresh, then choose the name.">
          {staff.length === 0 && <Callout tone="warn">No staff yet. Add them in Staff attendance first.</Callout>}
          {unknown.length === 0 ? <Empty>No new cards tapped in the last 7 days.</Empty> : (
            <ul className="space-y-2">
              {unknown.map((u) => (
                <li key={u.uid}>
                  <form action={assignCard} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="uid" value={u.uid} />
                    <span className="min-w-28 font-mono text-sm">{u.uid}</span>
                    <select name="staffId" required defaultValue="" aria-label={`Owner of card ${u.uid}`} className="input w-auto flex-1">
                      <option value="">Choose staff</option>
                      {staff.map((s) => <option key={s.id} value={s.id}>{s.name}{s.cardUid ? ' (replace card)' : ''}</option>)}
                    </select>
                    <button className="btn btn-sm">Assign</button>
                    <Link href={`/admin/staff?add=1&card=${u.uid}`} className="btn-secondary btn-sm">New employee</Link>
                  </form>
                </li>
              ))}
            </ul>
          )}
          {withCard.length > 0 && (
            <ul className="mt-4 space-y-2 border-t border-line pt-4">
              {withCard.map((s) => (
                <li key={s.id} className="flex items-center gap-3 text-sm">
                  <span className="flex-1 font-semibold">{s.name}</span>
                  <span className="font-mono text-xs text-muted">{s.cardUid}</span>
                  <form action={removeCard}><input type="hidden" name="staffId" value={s.id} /><button className="text-[13px] font-semibold text-red">Remove card</button></form>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <section className="card overflow-x-auto">
        <div className="px-5 py-4"><h2 className="font-display text-lg font-semibold">Latest taps</h2><p className="text-[13px] text-muted">Tick taps to delete them. Attendance already saved stays.</p></div>
        {taps.length === 0 ? <Empty>No taps yet.</Empty> : (
          <table className="w-full">
            <thead><tr><th className="th w-10"><SelectAll formId="bulk-taps" /></th><th className="th">Time</th><th className="th">Staff</th><th className="th">Card</th><th className="th">Reader showed</th><th className="th">Hours</th></tr></thead>
            <tbody>
              {taps.map((t) => (
                <tr key={t.id}>
                  <td className="td"><RowCheck formId="bulk-taps" id={t.id} /></td>
                  <td className="td whitespace-nowrap">{when(t.at)}</td>
                  <td className="td font-semibold">{(t.staffId && names.get(t.staffId)) || '—'}</td>
                  <td className="td font-mono text-xs">{t.uid}</td>
                  <td className="td">{t.result}</td>
                  <td className="td whitespace-nowrap">
                    {(() => {
                      const w = worked.get(t.id)
                      if (w?.seconds != null) return <><span className="font-bold text-leaf">{hms(w.seconds)}</span>{w.total != null && <div className="text-xs text-muted">Day total {hms(w.total)}</div>}</>
                      if (w?.note === 'working') return <Chip label="Working" tone="sky" />
                      if (w?.note === 'no-out') return <Chip label="No OUT tap" tone="red" />
                      if (w?.note === 'no-in') return <span className="text-xs text-muted">No IN tap</span>
                      return <span className="text-muted">—</span>
                    })()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <BulkBar formId="bulk-taps" action={deleteTaps} confirmText="Delete {n} taps from this list? Staff attendance is not changed." />
      {sp.wifi === '1' && (
        <Drawer title="Reader Wi-Fi" sub="Choose the Wi-Fi the reader should use" close="/admin/rfid">
          <ReaderWifi reader={reader.ip ?? ''} />
        </Drawer>
      )}
    </>
  )
}
