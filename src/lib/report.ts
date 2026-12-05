import 'server-only'
import { cache } from 'react'
import { db } from '@/lib/db'
import { addDays, day } from '@/lib/dates'

// Business figures for a period [from, to). Used by the admin overview, Reports and the CSV downloads.
export type Period = { from: Date; to: Date; label: string }

export function period(kind: string | undefined, today = day(0)): Period & { kind: 'day' | 'week' | 'month' | 'last' } {
  if (kind === 'day') return { kind: 'day', from: today, to: addDays(today, 1), label: 'Today' }
  if (kind === 'week') {
    const back = (today.getUTCDay() + 6) % 7 // Monday is the first day
    return { kind: 'week', from: addDays(today, -back), to: addDays(today, 7 - back), label: 'This week' }
  }
  if (kind === 'last') {
    const lf = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1))
    const lt = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))
    return { kind: 'last', from: lf, to: lt, label: new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(lf) }
  }
  const from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))
  const to = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1))
  return { kind: 'month', from, to, label: new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(from) }
}

export const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–')

// Money received is what was typed on the Income page (money that came in, added by hand), by the date of each entry.
export function figures({ from, to }: { from: Date; to: Date }) {
  return figuresFor(from.getTime(), to.getTime())
}

// Loaded once per page: the overview asks for the same period twice (totals and per salesperson).
const figuresFor = cache(async (fromAt: number, toAt: number) => {
  const range = { gte: new Date(fromAt), lt: new Date(toAt) }
  const [leads, trials, trialsDone, packages, received, money, delivered, notInterested, waste] = await Promise.all([
    db.lead.findMany({ where: { createdAt: range }, select: { source: true, ownerId: true } }),
    db.trialBox.findMany({ where: { createdAt: range }, select: { lead: { select: { ownerId: true } } } }),
    db.trialBox.findMany({ where: { status: 'DONE', updatedAt: range }, select: { result: true, lead: { select: { ownerId: true } } } }),
    db.package.findMany({ where: { createdAt: range }, select: { number: true, lead: { select: { ownerId: true } } } }),
    db.incomeEntry.findMany({ where: { date: range }, select: { item: true, amount: true } }),
    db.moneyEntry.findMany({ where: { date: range }, select: { type: true, amount: true, category: true } }),
    db.attendance.count({ where: { date: range, status: 'DELIVERED' } }),
    db.lead.findMany({ where: { status: 'NOT_INTERESTED', updatedAt: range }, select: { notInterestedReason: true } }),
    db.wastage.findMany({ where: { date: range }, select: { wasteKg: true, cutKg: true } }),
  ])
  // Grouped by what it was for ("Monthly pack", "Trial box"...), ignoring capital letters and extra spaces.
  const byItem = new Map<string, { label: string; total: number }>()
  for (const r of received) {
    const key = r.item.trim().toLowerCase()
    const row = byItem.get(key) ?? { label: r.item.trim() || 'Other', total: 0 }
    row.total += r.amount
    byItem.set(key, row)
  }
  const incomeBy = [...byItem.values()].sort((a, b) => b.total - a.total).map((r) => [r.label, r.total] as [string, number])
  const purchases = money.filter((m) => m.type === 'PURCHASE').reduce((a, m) => a + m.amount, 0)
  const expenses = money.filter((m) => m.type === 'EXPENSE').reduce((a, m) => a + m.amount, 0)
  const income = received.reduce((a, r) => a + r.amount, 0)
  const reasons = new Map<string, number>()
  for (const l of notInterested) reasons.set(l.notInterestedReason ?? 'No reason given', (reasons.get(l.notInterestedReason ?? 'No reason given') ?? 0) + 1)
  const sources = new Map<string, number>()
  for (const l of leads) sources.set(l.source, (sources.get(l.source) ?? 0) + 1)
  const byCategory = new Map<string, number>()
  for (const m of money) byCategory.set(m.category, (byCategory.get(m.category) ?? 0) + m.amount)
  return {
    leads: leads.length,
    sources: [...sources.entries()].sort((a, b) => b[1] - a[1]),
    trials: trials.length,
    trialsDone: trialsDone.length,
    trialsWon: trialsDone.filter((t) => t.result === 'MONTHLY').length,
    newMonthly: packages.filter((p) => p.number === 1).length,
    renewals: packages.filter((p) => p.number > 1).length,
    incomeBy,
    income,
    purchases,
    expenses,
    spent: purchases + expenses,
    profit: income - purchases - expenses,
    byCategory: [...byCategory.entries()].sort((a, b) => b[1] - a[1]),
    boxesDelivered: delivered,
    notInterested: [...reasons.entries()].sort((a, b) => b[1] - a[1]),
    wasteKg: Math.round(waste.reduce((a, w) => a + w.wasteKg, 0) * 10) / 10,
    cutKg: Math.round(waste.reduce((a, w) => a + w.cutKg, 0) * 10) / 10,
    ownerOf: { leads, trials, trialsDone, packages },
  }
})

// Per salesperson: leads added, calls made, trials booked, trial results and monthly packs started in the period.
// "Trial to monthly" is out of the trials that got a result, so it can never pass 100%. A pack started
// without a trial counts in Monthly packs but not in that rate.
export async function teamFigures({ from, to }: { from: Date; to: Date }) {
  const range = { gte: from, lt: to }
  const [users, calls, f] = await Promise.all([
    db.user.findMany({ where: { role: 'SALES' }, orderBy: { name: 'asc' } }),
    db.followUp.groupBy({ by: ['byId'], where: { createdAt: range }, _count: true }),
    figures({ from, to }),
  ])
  return users.map((u) => {
    const trials = f.ownerOf.trials.filter((t) => t.lead.ownerId === u.id).length
    const monthly = f.ownerOf.packages.filter((p) => p.number === 1 && p.lead.ownerId === u.id).length
    const results = f.ownerOf.trialsDone.filter((t) => t.lead.ownerId === u.id)
    const won = results.filter((t) => t.result === 'MONTHLY').length
    return {
      user: u,
      leads: f.ownerOf.leads.filter((l) => l.ownerId === u.id).length,
      calls: calls.find((c) => c.byId === u.id)?._count ?? 0,
      trials,
      trialResults: results.length,
      trialsWon: won,
      monthly,
      rate: pct(won, results.length),
    }
  })
}
