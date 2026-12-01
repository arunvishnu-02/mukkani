'use server'

import { randomBytes } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { requireUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { CARD, KEY_SETTING, MODE_SETTING, hashKey, readerState, type ReaderState } from '@/lib/rfid'

const PAGE = '/admin/rfid'
const put = (key: string, value: string) => db.setting.upsert({ where: { key }, create: { key, value }, update: { value } })
function done(error?: string): never {
  revalidatePath(PAGE)
  redirect(error ? `${PAGE}?error=${encodeURIComponent(error)}` : PAGE)
}

export async function checkReader(): Promise<ReaderState> {
  await requireUser(['ADMIN'])
  return readerState()
}

// The newest card tapped after the given time, for the employee form. owner is set when somebody has that card.
export async function cardTap(after: number) {
  await requireUser(['ADMIN'])
  const [scan, reader] = await Promise.all([db.rfidScan.findFirst({ where: { at: { gt: new Date(z.number().parse(after)) } }, orderBy: { at: 'desc' } }), readerState()])
  const owner = scan ? await db.staff.findUnique({ where: { cardUid: scan.uid }, select: { name: true } }) : null
  return { reader: reader.state, tap: scan ? { uid: scan.uid, at: scan.at.getTime(), owner: owner?.name ?? null } : null }
}

// The key is shown once. Only its fingerprint is stored.
export async function createDeviceKey(_: string | null): Promise<string> {
  await requireUser(['ADMIN'])
  const key = randomBytes(24).toString('base64url')
  await put(KEY_SETTING, hashKey(key))
  revalidatePath(PAGE)
  return key
}

export async function setRfidMode(form: FormData) {
  await requireUser(['ADMIN'])
  await put(MODE_SETTING, form.get('mode') === 'live' ? 'live' : 'test')
  done()
}

export async function assignCard(form: FormData) {
  await requireUser(['ADMIN'])
  const uid = String(form.get('uid') ?? '').trim().toUpperCase()
  const staff = z.string().uuid().safeParse(form.get('staffId'))
  if (!CARD.test(uid)) done('That card number is not valid')
  if (!staff.success) done('Choose the staff member')
  const taken = await db.staff.findUnique({ where: { cardUid: uid } })
  if (taken && taken.id !== staff.data) done(`That card already belongs to ${taken.name}`)
  await db.staff.update({ where: { id: staff.data }, data: { cardUid: uid } })
  done()
}

// Removes taps from the list. Staff attendance already saved from them stays as it is.
export async function deleteTaps(form: FormData) {
  await requireUser(['ADMIN'])
  const ids = form.getAll('ids').map(String).filter((x) => z.string().uuid().safeParse(x).success)
  await db.rfidScan.deleteMany({ where: { id: { in: ids } } })
  done()
}

export async function removeCard(form: FormData) {
  await requireUser(['ADMIN'])
  await db.staff.update({ where: { id: z.string().uuid().parse(form.get('staffId')) }, data: { cardUid: null } })
  done()
}
