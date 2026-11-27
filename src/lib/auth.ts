import 'server-only'
import { cache } from 'react'
import { redirect } from 'next/navigation'
import { db } from '@/lib/db'
import { readSession } from '@/lib/session'
import type { Role } from '@/generated/prisma/enums'

export const HOME: Record<Role, string> = { ADMIN: '/admin', SALES: '/dashboard', KITCHEN: '/kitchen', DELIVERY: '/delivery' }

export const currentUser = cache(async () => {
  const s = await readSession()
  if (!s) return null
  const user = await db.user.findUnique({ where: { id: s.uid } })
  if (!user || !user.active) return null
  // A password change ends every login made before it.
  if (user.passwordChangedAt && s.iat < Math.floor(user.passwordChangedAt.getTime() / 1000)) return null
  return user
})

// Admin may open every screen. Pass the roles that may use a page or action.
export async function requireUser(roles?: Role[]) {
  const user = await currentUser()
  if (!user) redirect('/login')
  if (roles && user.role !== 'ADMIN' && !roles.includes(user.role)) redirect(HOME[user.role])
  return user
}
