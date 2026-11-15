export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { bootstrap } = await import('@/lib/bootstrap')
  await bootstrap().catch((e) => console.error('Startup check failed:', e))
  const { startNightlyBackup } = await import('@/lib/backup')
  startNightlyBackup()
}

// Every server error is written to Team notices (admin), so a bug is seen without anyone having to report it.
// The same error on the same page is written once an hour, and a failed database never stops the page further.
const lastSeen = new Map<string, number>()
export async function onRequestError(err: unknown, request: { path: string; method: string }, context: { routeType: string }) {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const e = err as { message?: string; digest?: string; stack?: string }
  if (/NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK/.test(`${e.message} ${e.digest}`)) return
  const path = request.path.split('?')[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id')
  const key = `${path}|${(e.message ?? '').slice(0, 80)}`
  if (Date.now() - (lastSeen.get(key) ?? 0) < 3_600_000) return
  lastSeen.set(key, Date.now())
  console.error(`[app error] ${request.method} ${request.path}`, e.message)
  try {
    const { db } = await import('@/lib/db')
    await db.adminNotice.create({
      data: {
        text: `App error on ${path}`,
        detail: `${request.method} ${context.routeType}\n${(e.message ?? 'Unknown error').slice(0, 400)}${e.digest ? `\nRef: ${e.digest}` : ''}`,
        byName: 'System',
        byRole: 'SYSTEM',
      },
    })
  } catch {
    // the database itself is down: the monitor on the server reports that
  }
}
