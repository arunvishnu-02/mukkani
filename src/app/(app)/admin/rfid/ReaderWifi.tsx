'use client'

import { useEffect, useState } from 'react'
import type { ReaderState } from '@/lib/rfid'
import { checkReader, queueWifi } from './actions'
import { callReader } from './call-reader'

type Net = { ssid: string; rssi: number; secure: boolean }
type Say = { ok: boolean; text: string } | null

// Changes the Wi-Fi of the reader. "Connect now" talks to the reader directly (same Wi-Fi, page opened with http://).
// "Send through the website" works from anywhere, as long as the reader is online now.
export function ReaderWifi({ reader }: { reader: string }) {
  const [nets, setNets] = useState<Net[] | null>(null)
  const [ssid, setSsid] = useState('')
  const [pass, setPass] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState<'scan' | 'now' | 'site' | null>(null)
  const [say, setSay] = useState<Say>(null)
  const [state, setState] = useState<ReaderState | null>(null)

  useEffect(() => {
    let on = true
    const look = () => checkReader().then((r) => on && setState(r)).catch(() => {})
    look()
    const t = setInterval(look, 3000)
    return () => { on = false; clearInterval(t) }
  }, [])

  const bad = !ssid.trim() ? 'Choose or type the Wi-Fi name.' : pass && pass.length < 8 ? 'A Wi-Fi password has at least 8 characters.' : null
  const noReach = 'Could not reach the reader. This computer must be on the same Wi-Fi as the reader, and this page must be opened with http://. If the reader is online, use Send through the website instead.'

  async function scan() {
    setBusy('scan'); setSay(null)
    try {
      const list: Net[] = await callReader(state?.ip ?? reader, '/api/wifiscan', {}, 15000).then((r) => r.json())
      const best = new Map<string, Net>()
      for (const n of list) if (n.ssid && (best.get(n.ssid)?.rssi ?? -999) < n.rssi) best.set(n.ssid, n)
      setNets([...best.values()].sort((a, b) => b.rssi - a.rssi))
    } catch { setSay({ ok: false, text: noReach }) } finally { setBusy(null) }
  }

  async function now() {
    if (bad) return setSay({ ok: false, text: bad })
    setBusy('now'); setSay(null)
    try {
      const r = await callReader(state?.ip ?? reader, '/api/wificonnect', { method: 'POST', body: new URLSearchParams({ ssid: ssid.trim(), pass }) }, 10000)
      setSay({ ok: r.ok, text: `${await r.text()} If the new Wi-Fi is not the one this computer uses, press Connect reader on the RFID page again to give it the website address.` })
    } catch { setSay({ ok: false, text: noReach }) } finally { setBusy(null) }
  }

  async function site() {
    if (bad) return setSay({ ok: false, text: bad })
    setBusy('site'); setSay(null)
    try {
      const err = await queueWifi(ssid, pass)
      setSay(err ? { ok: false, text: err } : { ok: true, text: 'Sent. The reader takes it within 15 seconds and then moves to the new Wi-Fi. The answer shows below.' })
    } catch { setSay({ ok: false, text: 'Could not send. Check your internet and try again.' }) } finally { setBusy(null) }
  }

  return (
    <div className="space-y-4">
      <div role="status" className={`rounded-[10px] border px-3.5 py-2.5 text-[13px] ${state?.state === 'online' ? 'border-leaf bg-leaf-soft' : 'border-line bg-s2'}`}>
        <b>Reader: {state ? (state.state === 'online' ? 'online' : state.state === 'fault' ? 'sensor problem' : 'offline') : 'checking…'}</b>
        {state?.ip ? <> · address {state.ip}</> : null}
        {state?.wifi.waiting && <div className="mt-1 text-muted">A Wi-Fi change is waiting for the reader to pick it up.</div>}
        {state?.wifi.note && <div className="mt-1">Last Wi-Fi change: {state.wifi.note}</div>}
      </div>
      <div>
        <button type="button" className="btn-secondary btn-sm" onClick={scan} disabled={busy !== null}>{busy === 'scan' ? 'Looking…' : 'Find networks near the reader'}</button>
        {nets && (nets.length === 0 ? <p className="mt-2 text-[13px] text-muted">The reader sees no network. Try again.</p> : (
          <ul className="mt-2 max-h-52 space-y-1 overflow-y-auto">
            {nets.map((n) => (
              <li key={n.ssid}><button type="button" onClick={() => setSsid(n.ssid)} className={`flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm ${ssid === n.ssid ? 'border-brand bg-brand-soft' : 'border-line hover:border-brand'}`}><span className="flex-1 font-semibold">{n.ssid}</span><span className="text-xs text-muted">{n.secure ? 'password · ' : 'open · '}{n.rssi} dBm</span></button></li>
            ))}
          </ul>
        ))}
        <p className="mt-1 text-xs text-muted">The reader works only on 2.4 GHz Wi-Fi. Networks it cannot see are not listed.</p>
      </div>
      <div><label className="label">Wi-Fi name</label><input className="input" maxLength={32} value={ssid} onChange={(e) => setSsid(e.target.value)} autoComplete="off" /></div>
      <div>
        <label className="label">Wi-Fi password</label>
        <input className="input" type={show ? 'text' : 'password'} maxLength={63} value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="off" />
        <label className="mt-1 flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show password</label>
      </div>
      <div className="flex flex-wrap gap-2.5">
        <button type="button" className="btn flex-1" onClick={now} disabled={busy !== null}>{busy === 'now' ? 'Connecting…' : 'Connect now'}</button>
        <button type="button" className="btn-secondary flex-1" onClick={site} disabled={busy !== null}>{busy === 'site' ? 'Sending…' : 'Send through the website'}</button>
      </div>
      {say && <p role="alert" className={`text-[13px] font-semibold ${say.ok ? 'text-leaf' : 'text-red'}`}>{say.text}</p>}
      <p className="text-xs text-muted">Send through the website keeps the password in the database only until the reader picks it up, at most 10 minutes.</p>
    </div>
  )
}
