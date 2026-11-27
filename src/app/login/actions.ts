'use server'

import bcrypt from 'bcryptjs'
import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { db } from '@/lib/db'
import { HOME } from '@/lib/auth'
import { createSession, destroySession } from '@/lib/session'

// 5 wrong passwords for one username from one network address: wait 15 minutes. Kept in memory.
const MAX_TRIES = 5
const WAIT_MS = 15 * 60_000
const tries = new Map<string, { n: number; at: number }>()

export async function login(_: string | null, form: FormData): Promise<string | null> {
  const username = String(form.get('username') ?? '').trim().toLowerCase()
  const password = String(form.get('password') ?? '')
  const h = await headers()
  const ip = h.get('x-real-ip') ?? h.get('x-forwarded-for')?.split(',').at(-1)?.trim() ?? 'local'
  const key = `${ip}|${username}`
  const now = Date.now()
  if (tries.size > 5000) tries.clear()
  const t = tries.get(key)
  const recent = t && now - t.at < WAIT_MS ? t.n : 0
  if (recent >= MAX_TRIES) return 'Too many wrong tries. Please wait 15 minutes and try again.'
  const user = await db.user.findUnique({ where: { username } })
  if (!user || !user.active || !(await bcrypt.compare(password, user.passwordHash))) {
    tries.set(key, { n: recent + 1, at: now })
    return 'Wrong username or password.'
  }
  tries.delete(key)
  await createSession({ uid: user.id, role: user.role, name: user.name })
  redirect(HOME[user.role])
}

export async function logout() {
  await destroySession()
  redirect('/login')
}
