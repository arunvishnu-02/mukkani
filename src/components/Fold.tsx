'use client'

import { useState } from 'react'

// A card that shows only its title until it is tapped, then opens. The content stays on the page while closed,
// so what was typed in it is not lost when it is closed and opened again.
export function Fold({ title, sub, badge, defaultOpen = false, children }: { title: string; sub?: string; badge?: string; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className="card">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex min-h-14 w-full items-center gap-3 p-4 text-left sm:px-5">
        <span className="min-w-0 flex-1">
          <span className="block font-display text-lg font-semibold">{title}</span>
          {sub && <span className="block text-[13px] text-muted">{sub}</span>}
        </span>
        {badge && <span className="shrink-0 rounded-full bg-brand-soft px-2.5 py-1 text-xs font-semibold text-brand">{badge}</span>}
        <svg viewBox="0 0 20 20" className={`size-5 shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 7.5 5 5 5-5" /></svg>
      </button>
      <div hidden={!open} className="border-t border-line p-4 sm:px-5">{children}</div>
    </section>
  )
}
