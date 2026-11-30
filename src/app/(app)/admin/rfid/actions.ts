'use server'

import { randomBytes } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { requireUser } from '@/lib/auth'
import { db } from '@/lib/db'
import { CARD, KEY_SETTING, MODE_SETTING, hashKey } from '@/lib/rfid'

const PAGE = '/admin/rfid'
const put = (key: string, value: string) => db.setting.upsert({ where: { key }, create: { key, value }, update: { value } })
function done(error?: string): never {
  revalidatePath(PAGE)
  redirect(error ? `${PAGE}?error=${encodeURIComponent(error)}` : PAGE)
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

export async function removeCard(form: FormData) {
  await requireUser(['ADMIN'])
  await db.staff.update({ where: { id: z.string().uuid().parse(form.get('staffId')) }, data: { cardUid: null } })
  done()
}
