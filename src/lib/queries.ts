import 'server-only'
import { cache } from 'react'
import { db } from '@/lib/db'
import { addDays, day, isSunday, keyOf } from '@/lib/dates'
import { hasSwap, matchSwaps, splitList, type Swap } from '@/lib/menu'
import { isButtermilkDay, planPackage, type PackagePlan } from '@/lib/plan'
import type { Prisma } from '@/generated/prisma/client'
import type { AttendanceStatus } from '@/generated/prisma/enums'

export const leadInclude = {
  region: true,
  owner: { select: { name: true } },
  trialBoxes: { orderBy: { createdAt: 'desc' }, take: 1 },
  packages: { orderBy: { number: 'desc' }, take: 1 },
} satisfies Prisma.LeadInclude

export type LeadRow = Prisma.LeadGetPayload<{ include: typeof leadInclude }>

// A customer is anyone who has had a trial box or a package.
export const customerWhere: Prisma.LeadWhereInput = { OR: [{ trialBoxes: { some: {} } }, { packages: { some: {} } }] }

export async function regionsList() {
  return db.region.findMany({ orderBy: { name: 'asc' } })
}

const pkgInclude = { lead: { include: { region: true } } } satisfies Prisma.PackageInclude
export type PkgWithLead = Prisma.PackageGetPayload<{ include: typeof pkgInclude }>
export type Running = { pkg: PkgWithLead; plan: PackagePlan }

// The plan of every running package (one per customer: the oldest active one).
// Loaded once per page however many parts of the page ask for it.
export function runningPackages(today = day(0)): Promise<Running[]> {
  return runningAt(today.getTime())
}

// A customer on leave comes back on the day after the last leave day: status Paused with a return date that has
// passed becomes Active again, so they are on the sheet and off the "On leave" list without anyone tapping.
const resumeEnded = cache(async (at: number) => {
  const back = await db.lead.findMany({ where: { customerStatus: 'PAUSED', pausedUntil: { lt: new Date(at) } }, select: { id: true, pausedUntil: true } })
  if (back.length === 0) return
  // Write the leave days down as Absent before the pause is forgotten. Otherwise the days nobody entered would
  // count as boxes delivered once the customer is Active again, and the end date would jump back (leave lost).
  // Only adds rows for days with no entry; nothing already entered is changed.
  const packs = await db.package.findMany({ where: { status: 'ACTIVE', leadId: { in: back.map((b) => b.id) } }, orderBy: { number: 'asc' }, select: { leadId: true, startDate: true } })
  const startOf = new Map<string, Date>()
  for (const p of packs) if (!startOf.has(p.leadId)) startOf.set(p.leadId, p.startDate)
  for (const b of back) {
    const start = startOf.get(b.id)
    if (!start || !b.pausedUntil) continue
    const entered = await db.attendance.findMany({ where: { leadId: b.id, date: { gte: start } }, select: { date: true } })
    const last = entered.reduce<Date | null>((m, a) => (!m || a.date > m ? a.date : m), null)
    const rows: { leadId: string; date: Date; status: 'ABSENT'; remarks: string }[] = []
    for (let d = last ? addDays(last, 1) : start; d <= b.pausedUntil; d = addDays(d, 1)) {
      if (!isSunday(d)) rows.push({ leadId: b.id, date: d, status: 'ABSENT', remarks: 'On leave (paused)' })
    }
    if (rows.length) await db.attendance.createMany({ data: rows, skipDuplicates: true })
  }
  await db.lead.updateMany({ where: { id: { in: back.map((b) => b.id) }, customerStatus: 'PAUSED' }, data: { customerStatus: 'ACTIVE', pausedUntil: null } })
  await db.activity.createMany({ data: back.map((b) => ({ leadId: b.id, kind: 'status', text: 'Back from leave', detail: `Leave ended ${keyOf(b.pausedUntil!)}. Active again.` })) })
})

const runningAt = cache(async (at: number): Promise<Running[]> => {
  const today = new Date(at)
  await resumeEnded(at)
  const pkgs = await db.package.findMany({
    where: { status: 'ACTIVE' },
    include: pkgInclude,
    orderBy: [{ lead: { deliveryTime: 'asc' } }, { lead: { name: 'asc' } }],
  })
  const seen = new Set<string>()
  const first = [...pkgs].sort((a, b) => a.number - b.number).filter((p) => (seen.has(p.leadId) ? false : (seen.add(p.leadId), true)))
  const keep = new Set(first.map((p) => p.id))
  // Hand-set sheet order first (delivery route), then the delivery time and name order from the query.
  const list = pkgs.filter((p) => keep.has(p.id)).sort((a, b) => (a.lead.sheetOrder ?? 9999) - (b.lead.sheetOrder ?? 9999))
  if (list.length === 0) return []
  const minStart = list.reduce((m, p) => (p.startDate < m ? p.startDate : m), list[0].startDate)
  const att = await db.attendance.findMany({
    where: { leadId: { in: list.map((p) => p.leadId) }, date: { gte: minStart } },
    select: { leadId: true, date: true, status: true, boxes: true },
  })
  type Entry = { leadId: string; date: Date; status: AttendanceStatus | 'PLANNED'; boxes: number | null }
  const byLead = new Map<string, Entry[]>()
  for (const a of att) byLead.set(a.leadId, [...(byLead.get(a.leadId) ?? []), a])
  const hol = await holidaySet()
  // Boxes asked in advance for days still to come (a customer who sometimes takes 2).
  const asked = await db.boxPlan.findMany({ where: { leadId: { in: list.map((p) => p.leadId) }, date: { gte: today } }, select: { leadId: true, date: true, boxes: true } })
  for (const b of asked) byLead.set(b.leadId, [...(byLead.get(b.leadId) ?? []), { leadId: b.leadId, date: b.date, status: 'PLANNED' as const, boxes: b.boxes }])
  return list.map((pkg) => ({ pkg, plan: planFor(pkg, byLead.get(pkg.leadId) ?? [], today, hol) }))
})

// Packs that finished (26 boxes) but had a delivery or leave on this date, so a finished customer still shows
// on the sheet of their last days. Without this the row vanished the moment its 26th box was entered.
const finishedOn = cache(async (at: number): Promise<Running[]> => {
  const date = new Date(at)
  const pkgs = await db.package.findMany({ where: { status: 'COMPLETED', startDate: { lte: date, gte: addDays(date, -120) } }, include: pkgInclude })
  if (pkgs.length === 0) return []
  const minStart = pkgs.reduce((m, p) => (p.startDate < m ? p.startDate : m), pkgs[0].startDate)
  const att = await db.attendance.findMany({ where: { leadId: { in: pkgs.map((p) => p.leadId) }, date: { gte: minStart } }, select: { leadId: true, date: true, status: true, boxes: true } })
  const hol = await holidaySet()
  return pkgs
    .map((pkg) => ({ pkg, plan: planFor(pkg, att.filter((a) => a.leadId === pkg.leadId), day(0), hol) }))
    .filter(({ plan }) => { const k = plan.dayOn(date)?.kind; return k === 'delivered' || k === 'leave' || k === 'notDelivered' })
})

// Office holidays as YYYY-MM-DD keys, loaded once per request.
export const holidaySet = cache(async () => new Set((await db.holiday.findMany({ select: { date: true } })).map((h) => keyOf(h.date))))

function pausedFrom(attendance: { date: Date }[], start: Date, today: Date) {
  const last = attendance.reduce<Date | null>((m, a) => (a.date >= start && (!m || a.date > m) ? a.date : m), null)
  const from = last ? addDays(last, 1) : start
  return from < today ? from : today
}

export function planFor(
  pkg: { startDate: Date; status: string; boxesPerDay?: number; lead: { customerStatus: string; pausedUntil: Date | null } },
  attendance: { date: Date; status: 'DELIVERED' | 'ABSENT' | 'NOT_DELIVERED' | 'PLANNED'; boxes?: number | null }[],
  today = day(0),
  holidays?: Set<string>,
) {
  const entered = attendance.filter((a) => a.date >= pkg.startDate)
  const plan = planOnce(pkg, entered, today, holidays, attendance)
  // A pack whose 26 boxes "ran out" only because days were never entered (nobody entered anything for a stretch
  // up to today) would drop off the sheet while the customer still gets boxes. Those missing days are then
  // treated as no box, so the month carries on and the customer stays on the sheet.
  if (pkg.status === 'ACTIVE' && plan.end && plan.end < today && !plan.done && entered.length > 0) {
    const real = entered.filter((a) => a.status !== 'PLANNED')
    const last = real.reduce((m, a) => (a.date > m ? a.date : m), pkg.startDate)
    const have = new Set(entered.map((a) => keyOf(a.date)))
    const gap: typeof entered = []
    for (let d = addDays(last, 1); d < today; d = addDays(d, 1)) if (!have.has(keyOf(d))) gap.push({ date: d, status: 'ABSENT' })
    if (gap.length) return planOnce(pkg, [...entered, ...gap], today, holidays, attendance)
  }
  return plan
}

function planOnce(
  pkg: Parameters<typeof planFor>[0],
  entered: Parameters<typeof planFor>[1],
  today: Date,
  holidays: Set<string> | undefined,
  attendance: Parameters<typeof planFor>[1],
) {
  return planPackage({
    holidays,
    start: pkg.startDate,
    attendance: entered,
    boxesPerDay: pkg.boxesPerDay,
    // A paused customer is off from the day after their last entered day (not only from today), so days
    // nobody entered after they went on leave do not count as boxes delivered.
    pause: pkg.lead.customerStatus === 'PAUSED' ? { from: pausedFrom(attendance, pkg.startDate, today), until: pkg.lead.pausedUntil } : null,
    stopped: pkg.lead.customerStatus === 'INACTIVE' || pkg.status === 'CANCELLED',
    today,
  })
}

export async function packagePlan(packageId: string, today = day(0)) {
  const pkg = await db.package.findUniqueOrThrow({ where: { id: packageId }, include: pkgInclude })
  const att = await db.attendance.findMany({ where: { leadId: pkg.leadId, date: { gte: pkg.startDate } }, select: { date: true, status: true, boxes: true } })
  const asked = await db.boxPlan.findMany({ where: { leadId: pkg.leadId, date: { gte: today } }, select: { date: true, boxes: true } })
  return { pkg, plan: planFor(pkg, [...att, ...asked.map((b) => ({ date: b.date, status: 'PLANNED' as const, boxes: b.boxes }))], today, await holidaySet()) }
}

export type SheetRow = {
  pkg: PkgWithLead
  lead: PkgWithLead['lead']
  dayNo: number | null
  boxes: number // boxes going out that day (the pack's boxes per day, or what was entered)
  absent: boolean
  bm: number
  altBox: number | null
  swap: Swap | null
  isNew: boolean
  attendance: { status: string; boxBack: boolean | null; remarks: string | null; buttermilk: boolean; boxes: number | null } | null
}

// Everyone on the attendance sheet for a date: monthly customers due that day plus trial boxes.
export async function daySheet(date: Date) {
  const today = day(0)
  const [all, menu, attendance, altBoxes, trials, paused] = await Promise.all([
    runningPackages(today),
    db.menu.findUnique({ where: { date } }),
    db.attendance.findMany({ where: { date } }),
    db.altBox.findMany({ where: { givenOn: date } }),
    db.trialBox.findMany({ where: { deliveryDate: date }, include: { lead: { include: { region: true } } }, orderBy: { lead: { deliveryTime: 'asc' } } }),
    db.lead.findMany({ where: { customerStatus: 'PAUSED', OR: [{ pausedUntil: null }, { pausedUntil: { gte: date } }], packages: { some: { status: 'ACTIVE' } } }, include: { region: true }, orderBy: { name: 'asc' } }),
  ])
  const covering = all.filter((r) => r.pkg.startDate <= date)
  const have = new Set(covering.map((r) => r.pkg.leadId))
  const finished = (await finishedOn(date.getTime())).filter((r) => !have.has(r.pkg.leadId))
  // Keep the hand-set route order with the finished customers in their places.
  const running = finished.length ? [...covering, ...finished].sort((a, b) => (a.pkg.lead.sheetOrder ?? 9999) - (b.pkg.lead.sheetOrder ?? 9999)) : covering
  const att = new Map(attendance.map((a) => [a.leadId, a]))
  const alt = new Map(altBoxes.map((a) => [a.leadId, a.boxNo]))
  const holiday = await db.holiday.findUnique({ where: { date } })
  const due = isSunday(date) || holiday
    ? []
    : running.filter(({ plan }) => {
        const d = plan.dayOn(date)
        return d && (d.kind === 'planned' || d.kind === 'delivered' || d.kind === 'leave' || d.kind === 'notDelivered')
      })
  const menuFruits = splitList(menu?.fruits)
  const swaps = menu ? matchSwaps([...due.map((r) => r.pkg.lead), ...trials.map((t) => t.lead)], menuFruits, splitList(menu.swapFruits), { menu: menu.salad, swapTo: menu.swapSalad }) : new Map<string, Swap>()
  const rows: SheetRow[] = due.map(({ pkg, plan }) => {
    const d = plan.dayOn(date)!
    const a = att.get(pkg.leadId)
    return {
      pkg,
      lead: pkg.lead,
      dayNo: d.dayNo,
      boxes: d.kind === 'leave' ? 0 : d.boxes || pkg.boxesPerDay,
      absent: d.kind === 'leave',
      bm: isButtermilkDay(date) ? pkg.buttermilkQty : 0,
      altBox: alt.get(pkg.leadId) ?? null,
      swap: swaps.get(pkg.leadId) ?? null,
      isNew: pkg.number === 1 && d.dayNo != null && d.dayNo === d.boxes,
      attendance: a ? { status: a.status, boxBack: a.boxBack, remarks: a.remarks, buttermilk: a.buttermilk, boxes: a.boxes } : null,
    }
  })
  const boxes = rows.reduce((n, r) => n + (r.absent ? 0 : r.boxes), 0) + trials.length
  return {
    holiday,
    menu,
    rows,
    trials: trials.map((t) => ({ trial: t, swap: swaps.get(t.leadId) ?? null, attendance: att.get(t.leadId) ?? null })),
    paused,
    boxes,
    monthly: rows.filter((r) => !r.absent).length,
    swapCount: [...swaps.values()].filter((s) => hasSwap(s)).length,
    buttermilk: rows.reduce((a, r) => a + (r.absent ? 0 : r.bm), 0),
    altBoxes: altBoxes.length,
    entered: rows.filter((r) => r.attendance).length + trials.filter((t) => att.has(t.leadId)).length,
  }
}

// Swap fruit totals for the kitchen: { Apple: 3, Guava: 2 }
export function swapTotals(swaps: (Swap | null)[]) {
  const out = new Map<string, number>()
  for (const s of swaps) if (s?.swapTo) out.set(s.swapTo, (out.get(s.swapTo) ?? 0) + 1)
  return [...out.entries()].sort((a, b) => b[1] - a[1])
}

export function groupByRegion<T>(rows: T[], region: (r: T) => string | null | undefined) {
  const m = new Map<string, T[]>()
  for (const r of rows) {
    const k = region(r) ?? 'No region'
    m.set(k, [...(m.get(k) ?? []), r])
  }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
}

// Birthdays today, by day and month of the date of birth.
export async function birthdaysToday() {
  const t = day(0)
  const leads = await db.lead.findMany({ where: { dob: { not: null }, status: { not: 'NOT_INTERESTED' } } })
  return leads.filter((l) => l.dob!.getUTCDate() === t.getUTCDate() && l.dob!.getUTCMonth() === t.getUTCMonth())
}

