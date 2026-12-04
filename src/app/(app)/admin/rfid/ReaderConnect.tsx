'use client'

import { useState } from 'react'
import { callReader } from './call-reader'

// Tells the reader which website address to send taps to. The browser talks to the reader directly,
// so this computer must be on the same Wi-Fi as the reader, and the page must be opened with http://.
export function ReaderConnect({ site, reader }: { site: string; reader: string }) {
  const [address, setAddress] = useState(site)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  async function connect() {
    if (!/^https?:\/\/.+\/api\/rfid$/.test(address.trim())) return setMsg({ ok: false, text: 'The website address must start with http:// or https:// and end with /api/rfid.' })
    setBusy(true)
    setMsg(null)
    try {
      const body = new URLSearchParams({ endpoint: address.trim() })
      const r = await callReader(reader, '/api/crmadd', { method: 'POST', body }, 8000)
      const text = await r.text()
      if (!r.ok) return setMsg({ ok: false, text })
      const known: string[] = await callReader(reader, '/api/crmlist', {}, 5000).then((x) => x.json()).catch(() => [])
      setMsg({ ok: true, text: `${text}${known.length ? ` The reader now knows: ${known.join(', ')}` : ''} The signal above should turn green within 15 seconds.` })
    } catch {
      setMsg({ ok: false, text: 'Could not reach the reader. Check that this computer is on the same Wi-Fi as the reader and that this page was opened with http:// (a page opened with https:// cannot call the reader).' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-4 space-y-2.5 border-t border-line pt-4">
      <div>
        <div className="text-[13px] font-semibold">Connect the reader to this website</div>
        <p className="text-[13px] text-muted">The reader finds this page by its name on the Wi-Fi, so no reader address is needed. It keeps up to 5 website addresses.</p>
      </div>
      <div><label className="label">Website address for the reader</label><input className="input" value={address} onChange={(e) => setAddress(e.target.value)} /></div>
      <button type="button" className="btn btn-sm" onClick={connect} disabled={busy}>{busy ? 'Connecting…' : 'Connect reader'}</button>
      {msg && <p role="status" className={`text-[13px] font-semibold ${msg.ok ? 'text-leaf' : 'text-red'}`}>{msg.text}</p>}
    </div>
  )
}
