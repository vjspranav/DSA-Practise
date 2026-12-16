import { useEffect, useRef, useState } from 'react'
import { toks } from './model'

// Editable chips for int[] / char[] / string[] (and the linked lists, with arrows and a null tail).
// Enter adds a chip, Backspace on an empty chip removes it, the grip drags to reorder, pasting
// "[1,2,3]" or "1 2 3" fills the whole array.
export default function ArrayChips({ items, onChange, check, arrows = false, nullTail = false, label = 'item', addLabel = '' }) {
  const refs = useRef([])
  const focusAt = useRef(null)
  const [drag, setDrag] = useState(-1)
  const [over, setOver] = useState(-1)
  const [note, setNote] = useState('')

  useEffect(() => {
    if (focusAt.current == null) return
    const el = refs.current[focusAt.current]
    focusAt.current = null
    if (el) { el.focus(); el.select() }
  })
  useEffect(() => {
    if (!note) return undefined
    const t = setTimeout(() => setNote(''), 2400)
    return () => clearTimeout(t)
  }, [note])

  const set = (next, focus = null) => { focusAt.current = focus; onChange(next) }
  const move = (from, to) => {
    if (from === to || from < 0) return
    const next = [...items]
    const [m] = next.splice(from, 1)
    next.splice(to, 0, m)
    set(next, to)
  }
  const focus = i => { const el = refs.current[i]; if (el) { el.focus(); el.select() } }

  return (
    <div className="ti-chips" role="group" aria-label={label}>
      {items.map((v, i) => {
        const msg = check ? check(v) : null
        return (
          <span key={i} className="ti-fragment">
            {arrows && i > 0 && <span className="ti-arr ms" aria-hidden="true">arrow_forward</span>}
            <div
              className={`ti-cc${msg ? ' bad' : ''}${drag === i ? ' drag' : ''}${over === i && drag !== i ? ' over' : ''}`}
              title={msg || undefined}
              draggable={false}
              onDragStart={e => { setDrag(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)) }}
              onDragEnd={e => { e.currentTarget.draggable = false; setDrag(-1); setOver(-1) }}
              onDragOver={e => { if (drag < 0) return; e.preventDefault(); setOver(i) }}
              onDrop={e => { if (drag < 0) return; e.preventDefault(); const from = drag; setDrag(-1); setOver(-1); move(from, i) }}
            >
              <span className="grip" title="Drag to reorder" onPointerDown={e => { e.currentTarget.parentElement.draggable = true }}>
                <span className="ms">drag_indicator</span>
              </span>
              <input
                ref={el => { refs.current[i] = el }}
                value={v}
                style={{ width: `${Math.max(2, String(v).length + 0.6)}ch` }}
                spellCheck={false} autoComplete="off"
                aria-label={`${label} ${i + 1}`} aria-invalid={!!msg}
                onChange={e => set(items.map((x, k) => (k === i ? e.target.value : x)))}
                onKeyDown={e => {
                  const el = e.currentTarget
                  if (e.key === 'Enter' || ((e.key === ',' || e.key === ' ') && el.value.trim() !== '')) {
                    e.preventDefault()
                    set([...items.slice(0, i + 1), '', ...items.slice(i + 1)], i + 1)
                  } else if (e.key === 'Backspace' && el.value === '') {
                    e.preventDefault()
                    set(items.filter((_, k) => k !== i), Math.max(0, i - 1))
                  } else if (e.key === 'ArrowLeft' && el.selectionStart === 0 && el.selectionEnd === 0 && i > 0) {
                    e.preventDefault(); focus(i - 1)
                  } else if (e.key === 'ArrowRight' && el.selectionStart === el.value.length && i < items.length - 1) {
                    e.preventDefault(); focus(i + 1)
                  }
                }}
                onPaste={e => {
                  const text = e.clipboardData.getData('text')
                  const k = toks(text)
                  if (k.length > 1 || /[[\]]/.test(text)) {
                    e.preventDefault()
                    set(k, Math.max(0, k.length - 1))
                    setNote(`Filled ${k.length} value${k.length === 1 ? '' : 's'} from paste`)
                  }
                }}
              />
              <button type="button" className="x" title="Remove" aria-label={`Remove ${label} ${i + 1}`} tabIndex={-1}
                onClick={() => set(items.filter((_, k) => k !== i), items.length > 1 ? Math.max(0, i - 1) : null)}>
                <span className="ms">close</span>
              </button>
            </div>
          </span>
        )
      })}
      {nullTail && items.length > 0 && (
        <span className="ti-fragment"><span className="ti-arr ms" aria-hidden="true">arrow_forward</span><span className="ti-nul">null</span></span>
      )}
      <button type="button" className="ti-add" title="Add value (Enter in a chip does the same)" aria-label={`Add ${label}`}
        onClick={() => set([...items, ''], items.length)}>
        <span className="ms">add</span>{addLabel}
      </button>
      {note && <span className="ti-hint" role="status">{note}</span>}
    </div>
  )
}
