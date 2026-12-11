import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { day, dayInput, fmtDay } from '@/lib/dates'
import { rupees } from '@/lib/labels'
import { Callout, Chip, Drawer, Empty, ErrorNote, PageHeader, Tile, Tiles } from '@/components/ui'
import { ConfirmButton } from '@/components/ConfirmButton'
import { DateField } from '@/components/DateField'
import { CardField } from '../staff/CardField'
import { LateWarning } from '@/components/LateWarning'
import { lateNow } from '@/lib/hrm'
import { deleteEmployee, saveEmployee, setEmployeeActive } from './actions'

const KIND: Record<string, string> = { KITCHEN: 'Kitchen', DELIVERY: 'Delivery', OFFICE: 'Office / Admin / Sales' }

// HRM › Employees: the master list of every employee (kitchen, delivery, office, admin, sales).
// Add, edit, remove and delete live here. Salary, shift and RFID card are kept on the employee.
export default async function Employees({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser(['ADMIN'])
  const sp = await searchParams
  const today = day(0)
  const late = await lateNow()
  const [staff, removed, shifts] = await Promise.all([
    db.staff.findMany({ where: { active: true }, include: { shift: true, shiftTwo: true }, orderBy: [{ kind: 'asc' }, { name: 'asc' }] }),
    db.staff.findMany({ where: { active: false }, orderBy: { name: 'asc' } }),
    db.shift.findMany({ orderBy: { startTime: 'asc' } }),
  ])
  const self = '/admin/hrm'
  const edit = sp.edit ? [...staff, ...removed].find((x) => x.id === sp.edit) ?? null : null
  const editFull = edit ? await db.staff.findUnique({ where: { id: edit.id } }) : null
  const newCard = sp.card && /^[0-9A-F]{8,20}$/.test(sp.card) && ![...staff, ...removed].some((x) => x.cardUid === sp.card) ? sp.card : null
  const formOpen = !!edit || sp.add === '1'
  const openedAt = new Date().getTime()
  const payroll = staff.reduce((a, x) => a + (x.salary ?? 0), 0)
  const noSalary = staff.filter((x) => !x.salary).length
  return (
    <>
      <PageHeader title="Employees" crumb="HRM" sub="Everyone who works for Mukkani: add, edit, remove. Only admin sees HRM.">
        <Link href={`${self}?add=1`} scroll={false} className="btn">Add employee</Link>
      </PageHeader>
      <ErrorNote error={formOpen ? undefined : sp.error} />
      <LateWarning late={late} />
      {sp.saved && <Callout tone="leaf">{sp.saved === 'new' ? 'New employee added.' : sp.saved === 'deleted' ? 'Employee deleted.' : 'Employee saved.'}</Callout>}
      <Tiles cols={4}>
        <Tile label="Employees" value={staff.length} sub={`${staff.filter((x) => x.kind === 'KITCHEN').length} kitchen · ${staff.filter((x) => x.kind === 'DELIVERY').length} delivery · ${staff.filter((x) => x.kind === 'OFFICE').length} office`} />
        <Tile label="Monthly salary total" value={rupees(payroll)} sub="of everyone with a salary set" tone="brand" />
        <Tile label="No salary set" value={noSalary} sub="open Edit and enter it" tone={noSalary ? 'warn' : 'muted'} />
        <Tile label="With RFID card" value={staff.filter((x) => x.cardUid).length} sub={`of ${staff.length}`} tone="leaf" />
      </Tiles>
      <section className="card overflow-x-auto">
        {staff.length === 0 ? <Empty>No employees yet. Tap Add employee.</Empty> : (
          <table className="w-full text-left text-sm">
            <thead><tr><th className="th">Code</th><th className="th">Name</th><th className="th">Work</th><th className="th">Phone</th><th className="th">Monthly salary</th><th className="th">Shift</th><th className="th">Card</th><th className="th"></th></tr></thead>
            <tbody>
              {staff.map((x) => (
                <tr key={x.id} className="border-t border-line">
                  <td className="td text-muted">{x.employeeCode ?? '–'}</td>
                  <td className="td font-semibold"><Link href={`${self}/${x.id}`} className="hover:underline">{x.name}</Link>{late.some((l) => l.id === x.id) && <span className="ml-1.5"><Chip label="late today" tone="warn" /></span>}{x.joinDate && <div className="text-xs font-normal text-muted">joined {fmtDay(x.joinDate)}</div>}</td>
                  <td className="td">{x.designation ?? KIND[x.kind]}<div className="text-xs text-muted">{KIND[x.kind]}</div></td>
                  <td className="td">{x.phone ?? '–'}</td>
                  <td className="td font-semibold">{x.salary ? rupees(x.salary) : <Chip label="not set" tone="warn" />}</td>
                  <td className="td">{x.shift ? `${x.shift.name} ${x.shift.startTime}-${x.shift.endTime}` : <span className="text-muted">default</span>}{x.shiftTwo && <div className="text-xs text-muted">+ {x.shiftTwo.name} {x.shiftTwo.startTime}-{x.shiftTwo.endTime}</div>}</td>
                  <td className="td">{x.cardUid ? <Chip label="has card" tone="leaf" /> : <Chip label="no card" tone="muted" />}</td>
                  <td className="td whitespace-nowrap">
                    <div className="flex items-center gap-3">
                      <Link href={`${self}?edit=${x.id}`} scroll={false} className="text-xs font-semibold text-brand">Edit</Link>
                      <form action={setEmployeeActive}><input type="hidden" name="id" value={x.id} /><button name="active" value="no" className="text-xs font-semibold text-red">Remove</button></form>
                      <form action={deleteEmployee}><input type="hidden" name="id" value={x.id} /><ConfirmButton message={`Delete ${x.name} for good? Only possible when there are no attendance or pay records.`} className="text-xs font-semibold text-muted hover:text-red">Delete</ConfirmButton></form>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {removed.length > 0 && (
        <section className="card">
          <div className="px-5 py-4"><h2 className="font-display text-lg font-semibold">Removed</h2><p className="text-[13px] text-muted">Off the list, but old attendance and pay records stay. Add back at any time.</p></div>
          <div className="space-y-1.5 px-5 pb-4">
            {removed.map((x) => (
              <div key={x.id} className="flex items-center gap-3 rounded-[10px] border border-dashed border-line px-3 py-2 text-sm text-muted">
                <span className="flex-1">{x.name} · {x.designation ?? KIND[x.kind]}</span>
                <Link href={`${self}?edit=${x.id}`} scroll={false} className="text-xs font-semibold text-brand">Edit</Link>
                <form action={setEmployeeActive}><input type="hidden" name="id" value={x.id} /><button name="active" value="yes" className="text-xs font-semibold text-brand">Add back</button></form>
                <form action={deleteEmployee}><input type="hidden" name="id" value={x.id} /><ConfirmButton message={`Delete ${x.name} for good? Only possible when there are no attendance or pay records.`} className="text-xs font-semibold text-muted hover:text-red">Delete</ConfirmButton></form>
              </div>
            ))}
          </div>
        </section>
      )}
      {formOpen && (
        <Drawer title={edit ? `Edit ${edit.name}` : 'Add employee'} sub="Employee details, salary, shift and RFID card" close={self} wide>
          <form key={`${edit?.id ?? 'new'}-${newCard ?? ''}-${staff.length}`} action={saveEmployee} className="space-y-3.5">
            {edit && <input type="hidden" name="id" value={edit.id} />}
            <input type="hidden" name="back" value={self} />
            <ErrorNote error={sp.error} />
            <div className="grid grid-cols-2 gap-2.5">
              <div><label className="label" htmlFor="e-name">Name *</label><input id="e-name" name="name" required className="input" defaultValue={edit?.name} /></div>
              <div><label className="label" htmlFor="e-code">Employee code</label><input id="e-code" name="employeeCode" maxLength={20} className="input" defaultValue={editFull?.employeeCode ?? ''} placeholder="MK001" /></div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div><label className="label" htmlFor="e-kind">Work</label><select id="e-kind" name="kind" className="input" defaultValue={edit?.kind ?? 'KITCHEN'}><option value="KITCHEN">Kitchen staff</option><option value="DELIVERY">Delivery person</option><option value="OFFICE">Office / Admin / Sales</option></select></div>
              <div><label className="label" htmlFor="e-desig">Job title</label><input id="e-desig" name="designation" maxLength={60} className="input" defaultValue={editFull?.designation ?? ''} placeholder="Cook, Rider, Sales, Admin" /></div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div><label className="label" htmlFor="e-phone">Phone</label><input id="e-phone" name="phone" inputMode="tel" className="input" defaultValue={edit?.phone ?? ''} /></div>
              <div><label className="label" htmlFor="e-salary">Monthly salary (Rs)</label><input id="e-salary" name="salary" inputMode="numeric" className="input" defaultValue={editFull?.salary ?? ''} placeholder="15000" /></div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div><label className="label" htmlFor="e-shift">Shift</label><select id="e-shift" name="shiftId" className="input" defaultValue={editFull?.shiftId ?? ''}><option value="">Default hours</option>{shifts.map((h) => <option key={h.id} value={h.id}>{h.name} ({h.startTime}-{h.endTime})</option>)}</select></div>
              <div><label className="label" htmlFor="e-shift2">Second shift (kitchen)</label><select id="e-shift2" name="shift2Id" className="input" defaultValue={editFull?.shift2Id ?? ''}><option value="">None</option>{shifts.map((h) => <option key={h.id} value={h.id}>{h.name} ({h.startTime}-{h.endTime})</option>)}</select></div>
            </div>
            {shifts.length === 0 && <p className="text-xs text-muted">No shifts yet. Add them in HRM › Shifts; until then the default hours are used.</p>}
            <div className="grid grid-cols-2 gap-2.5">
              <div><label className="label">Date of birth</label><DateField name="dob" birthday max={dayInput(today)} defaultValue={dayInput(edit?.dob ?? editFull?.dob)} /></div>
              <div><label className="label">Joining date</label><DateField name="joinDate" defaultValue={edit ? dayInput(editFull?.joinDate) : dayInput(today)} /></div>
            </div>
            <div><label className="label" htmlFor="e-address">Address</label><textarea id="e-address" name="address" rows={2} maxLength={300} className="input" defaultValue={editFull?.address ?? ''} /></div>
            <div className="grid grid-cols-2 gap-2.5">
              <div><label className="label" htmlFor="e-ename">Emergency contact</label><input id="e-ename" name="emergencyName" maxLength={80} className="input" defaultValue={editFull?.emergencyName ?? ''} placeholder="Name, relation" /></div>
              <div><label className="label" htmlFor="e-ephone">Emergency phone</label><input id="e-ephone" name="emergencyPhone" maxLength={20} inputMode="tel" className="input" defaultValue={editFull?.emergencyPhone ?? ''} /></div>
            </div>
            <div><label className="label" htmlFor="e-bank">Bank or UPI for salary</label><input id="e-bank" name="bankDetails" maxLength={200} className="input" defaultValue={editFull?.bankDetails ?? ''} placeholder="UPI id, or bank name and account number" /></div>
            <div><label className="label" htmlFor="e-notes">Notes</label><input id="e-notes" name="notes" maxLength={500} className="input" defaultValue={editFull?.notes ?? ''} /></div>
            <CardField key={`${edit?.id ?? 'new'}-${newCard ?? ''}`} start={newCard ?? edit?.cardUid ?? ''} since={openedAt} />
            <div className="grid grid-cols-2 gap-2.5">
              <Link href={self} scroll={false} className="btn-secondary">Cancel</Link>
              <button className="btn">{edit ? 'Save changes' : 'Add employee'}</button>
            </div>
          </form>
        </Drawer>
      )}
    </>
  )
}
