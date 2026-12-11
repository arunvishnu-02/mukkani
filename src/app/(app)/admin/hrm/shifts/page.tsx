import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { SHIFT1, SHIFT2, DELIVERY_IN } from '@/lib/shifts'
import { Callout, Drawer, Empty, ErrorNote, PageHeader } from '@/components/ui'
import { ConfirmButton } from '@/components/ConfirmButton'
import { deleteShift, saveShift } from '../actions'

// HRM › Shifts: named work hours. A person's shift decides which RFID taps count as IN and OUT.
export default async function Shifts({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser(['ADMIN'])
  const sp = await searchParams
  const shifts = await db.shift.findMany({ include: { _count: { select: { first: true, second: true } } }, orderBy: { startTime: 'asc' } })
  const self = '/admin/hrm/shifts'
  const edit = sp.edit ? shifts.find((x) => x.id === sp.edit) ?? null : null
  const open = !!edit || sp.add === '1'
  return (
    <>
      <PageHeader title="Shifts" crumb="HRM" sub="Work hours for each kind of job. Pick a shift on the employee.">
        <Link href={`${self}?add=1`} scroll={false} className="btn">Add shift</Link>
      </PageHeader>
      <ErrorNote error={open ? undefined : sp.error} />
      {sp.saved && <Callout tone="leaf">{sp.saved === 'deleted' ? 'Shift deleted. People on it use the default hours again.' : 'Shift saved.'}</Callout>}
      <section className="card overflow-x-auto">
        {shifts.length === 0 ? <Empty>No shifts yet. Tap Add shift.</Empty> : (
          <table className="w-full text-left text-sm">
            <thead><tr><th className="th">Shift</th><th className="th">Start</th><th className="th">End</th><th className="th">People</th><th className="th"></th></tr></thead>
            <tbody>
              {shifts.map((x) => (
                <tr key={x.id} className="border-t border-line">
                  <td className="td font-semibold">{x.name}</td>
                  <td className="td">{x.startTime}</td>
                  <td className="td">{x.endTime}</td>
                  <td className="td">{x._count.first + x._count.second}</td>
                  <td className="td whitespace-nowrap">
                    <div className="flex items-center gap-3">
                      <Link href={`${self}?edit=${x.id}`} scroll={false} className="text-xs font-semibold text-brand">Edit</Link>
                      <form action={deleteShift}><input type="hidden" name="id" value={x.id} /><ConfirmButton message={`Delete the ${x.name} shift? People on it go back to the default hours.`} className="text-xs font-semibold text-red">Delete</ConfirmButton></form>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <Callout tone="sky">Default hours when a person has no shift: kitchen {SHIFT1[0]}-{SHIFT1[1]} (and {SHIFT2[0]}-{SHIFT2[1]} for the second shift), delivery in by {DELIVERY_IN}. For kitchen staff, a card tap outside their shift hours is refused and left for admin.</Callout>
      {open && (
        <Drawer title={edit ? `Edit ${edit.name}` : 'Add shift'} sub="Times are India time" close={self}>
          <form key={edit?.id ?? 'new'} action={saveShift} className="space-y-3.5">
            {edit && <input type="hidden" name="id" value={edit.id} />}
            <input type="hidden" name="back" value={self} />
            <ErrorNote error={sp.error} />
            <div><label className="label" htmlFor="s-name">Shift name *</label><input id="s-name" name="name" required maxLength={40} className="input" defaultValue={edit?.name} placeholder="Morning kitchen" /></div>
            <div className="grid grid-cols-2 gap-2.5">
              <div><label className="label" htmlFor="s-start">Start *</label><input id="s-start" name="startTime" type="time" required className="input" defaultValue={edit?.startTime ?? '03:00'} /></div>
              <div><label className="label" htmlFor="s-end">End *</label><input id="s-end" name="endTime" type="time" required className="input" defaultValue={edit?.endTime ?? '07:00'} /></div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <Link href={self} scroll={false} className="btn-secondary">Cancel</Link>
              <button className="btn">{edit ? 'Save changes' : 'Add shift'}</button>
            </div>
          </form>
        </Drawer>
      )}
    </>
  )
}
