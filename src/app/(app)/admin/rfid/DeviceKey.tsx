'use client'

import { useActionState } from 'react'
import { createDeviceKey } from './actions'

export function DeviceKey({ has }: { has: boolean }) {
  const [key, make, busy] = useActionState(createDeviceKey, null)
  return (
    <div className="space-y-3">
      <form action={make} onSubmit={(e) => { if (has && !window.confirm('Make a new key? The reader stops working until you put the new key in it.')) e.preventDefault() }}>
        <button className="btn btn-sm" disabled={busy}>{busy ? 'Making…' : has ? 'Make a new key' : 'Create device key'}</button>
      </form>
      {key && (
        <div className="rounded-[10px] bg-tur-soft p-3">
          <p className="text-[13px] font-semibold">Copy this into the reader code now. It is shown only once.</p>
          <code data-testid="device-key" className="mt-1 block break-all font-mono text-sm">{key}</code>
        </div>
      )}
    </div>
  )
}
