'use client'

import { useEffect, useState } from 'react'
import { cardTap } from '../rfid/actions'

// RFID card box on the employee form. While the form is open, a card tapped on the reader fills the number in.
export function CardField({ start, since }: { start: string; since: number }) {
  const [uid, setUid] = useState(start)
  const [note, setNote] = useState<{ tone: 'wait' | 'ok' | 'bad'; text: string }>({ tone: 'wait', text: 'Waiting for a card. Tap it on the reader now.' })
  useEffect(() => {
    let on = true
    let timer: ReturnType<typeof setTimeout>
    let after = since
    const check = async () => {
      try {
        const r = await cardTap(after)
        if (!on) return
        if (r.tap) {
          after = r.tap.at
          if (r.tap.owner && r.tap.uid !== start) setNote({ tone: 'bad', text: `That card already belongs to ${r.tap.owner}. Tap another card.` })
          else {
            setUid(r.tap.uid)
            setNote({ tone: 'ok', text: 'Card read. It is saved when you press the button below.' })
          }
        } else if (r.reader !== 'online') {
          setNote({ tone: 'bad', text: r.reader === 'fault' ? 'The card sensor is not working. Check its wires.' : 'The reader is offline. Check its power and Wi-Fi.' })
        } else {
          setNote((n) => (n.tone === 'bad' && n.text.startsWith('The ') ? { tone: 'wait', text: 'Waiting for a card. Tap it on the reader now.' } : n))
        }
      } catch {
        if (on) setNote({ tone: 'bad', text: 'Cannot check the reader. Reload the page.' })
      }
      if (on) timer = setTimeout(check, 1500)
    }
    timer = setTimeout(check, 300)
    return () => { on = false; clearTimeout(timer) }
  }, [since, start])
  const color = { wait: 'bg-tur-soft text-warn', ok: 'bg-leaf-soft text-leaf', bad: 'bg-red-soft text-red' }[note.tone]
  return (
    <div>
      <label className="label" htmlFor="staff-card">RFID card number</label>
      <div className="flex gap-2">
        <input id="staff-card" name="cardUid" value={uid} readOnly className="input flex-1 font-mono" placeholder="Tap a card" />
        {uid && <button type="button" onClick={() => { setUid(''); setNote({ tone: 'wait', text: 'Card removed from this form. Tap a card to add one.' }) }} className="btn-secondary btn-sm">Clear</button>}
      </div>
      <p role="status" className={`mt-1.5 rounded-lg px-3 py-2 text-[13px] font-medium ${color}`}>{note.text}</p>
    </div>
  )
}
