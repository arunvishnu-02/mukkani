import Link from 'next/link'
import { Callout } from '@/components/ui'
import { minutesText } from '@/lib/late'
import type { LateNow } from '@/lib/hrm'

// Warning for admin: who is late today. Each name opens that person's profile.
export function LateWarning({ late }: { late: LateNow[] }) {
  if (late.length === 0) return null
  return (
    <Callout tone="warn">
      <b>Late today ({late.length}):</b>{' '}
      {late.map((l, i) => (
        <span key={l.id}>
          {i > 0 && ' · '}
          <Link href={`/admin/hrm/${l.id}`} className="font-semibold underline">{l.name}</Link>{' '}
          {l.kind === 'late' ? `came in at ${l.inTime}, ${minutesText(l.minutes)} late (shift ${l.start})` : `not in yet, shift started ${l.start} (${minutesText(l.minutes)} ago)`}
        </span>
      ))}
    </Callout>
  )
}
