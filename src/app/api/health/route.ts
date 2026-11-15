import { db } from '@/lib/db'

// Used by the server monitor: answers 200 only when the app can reach its database.
export const dynamic = 'force-dynamic'
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`
    return Response.json({ ok: true })
  } catch {
    return Response.json({ ok: false }, { status: 503 })
  }
}
