'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { ReaderState } from '@/lib/rfid'
import { checkReader } from './actions'

const LOOK = {
  online: { box: 'border-leaf bg-leaf-soft', dot: 'bg-leaf', text: 'text-leaf', title: 'Reader ONLINE' },
  fault: { box: 'border-red bg-red-soft', dot: 'bg-red', text: 'text-red', title: 'Reader connected, but card sensor NOT working' },
  offline: { box: 'border-red bg-red-soft', dot: 'bg-red', text: 'text-red', title: 'Reader OFFLINE' },
  unknown: { box: 'border-line bg-s2', dot: 'bg-muted', text: 'text-muted', title: 'Cannot check the reader' },
}

// Green or red signal for the card reader, checked every 5 seconds. A new tap also refreshes the list below.
export function ReaderSignal({ first }: { first: ReaderState }) {
  const [now, setNow] = useState<ReaderState | null>(first)
  const lastTap = useRef(first.lastTap)
  const router = useRouter()
  useEffect(() => {
    let on = true
    let timer: ReturnType<typeof setTimeout>
    const check = async () => {
      try {
        const r = await checkReader()
        if (!on) return
        setNow(r)
        if (r.lastTap !== lastTap.current) { lastTap.current = r.lastTap; router.refresh() }
      } catch {
        if (on) setNow(null)
      }
      if (on) timer = setTimeout(check, 5000)
    }
    timer = setTimeout(check, 5000)
    return () => { on = false; clearTimeout(timer) }
  }, [router])
  const look = LOOK[now?.state ?? 'unknown']
  const hint = !now ? 'Check your internet or reload the page.'
    : now.ago == null ? 'The reader has never connected.'
    : now.state === 'offline' ? `Last heard ${now.ago < 120 ? `${now.ago} seconds` : now.ago < 7200 ? `${Math.round(now.ago / 60)} minutes` : `${Math.round(now.ago / 3600)} hours`} ago. Check its power and Wi-Fi.`
    : now.state === 'fault' ? 'Check the wires between the sensor and the board.'
    : `Ready for card taps.${now.ip ? ` Reader address: ${now.ip}` : ''}`
  return (
    <div role="status" className={`flex items-center gap-3 rounded-[10px] border px-4 py-3 ${look.box}`}>
      <span className="relative flex size-4 shrink-0">
        {now?.state === 'online' && <span className={`absolute inline-flex size-full animate-ping rounded-full opacity-60 ${look.dot}`} />}
        <span className={`relative inline-flex size-4 rounded-full ${look.dot}`} />
      </span>
      <div><div className={`text-[15px] font-bold ${look.text}`}>{look.title}</div><div className="text-[13px] text-muted">{hint}</div></div>
    </div>
  )
}
