'use client'

import Link from 'next/link'
import { useState } from 'react'

export type Task = { id: string; label: string; hint: string; badge?: string; href?: string; panel?: React.ReactNode }

// Big buttons, one for each job of the day. Tapping a button opens only that job's form under the buttons;
// tapping it again closes it. The forms stay on the page while closed, so what was typed is not lost.
export function TaskButtons({ tasks, defaultId }: { tasks: Task[]; defaultId?: string }) {
  const [active, setActive] = useState<string | null>(defaultId ?? null)
  const box = 'flex min-h-[92px] flex-col items-start justify-between gap-1 rounded-2xl border p-3.5 text-left transition-colors active:scale-[.98]'
  return (
    <div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {tasks.map((t) => {
          const on = active === t.id
          const inner = (
            <>
              <span className="font-display text-[17px] leading-tight font-semibold">{t.label}</span>
              <span className={`text-xs ${on ? 'text-white/85' : 'text-muted'}`}>{t.hint}</span>
              {t.badge && <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${on ? 'bg-white/20 text-white' : 'bg-brand-soft text-brand'}`}>{t.badge}</span>}
            </>
          )
          return t.href ? (
            <Link key={t.id} href={t.href} className={`${box} border-line bg-white hover:border-brand`}>{inner}</Link>
          ) : (
            <button key={t.id} type="button" aria-expanded={on} onClick={() => setActive(on ? null : t.id)} className={`${box} ${on ? 'border-brand bg-brand text-white' : 'border-line bg-white hover:border-brand'}`}>{inner}</button>
          )
        })}
      </div>
      {tasks.filter((t) => t.panel).map((t) => (
        <div key={t.id} hidden={active !== t.id} className="card mt-3 max-w-xl p-4 sm:p-5">
          <h2 className="mb-3 font-display text-lg font-semibold">{t.label}</h2>
          {t.panel}
        </div>
      ))}
    </div>
  )
}
