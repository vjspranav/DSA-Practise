import { useState } from 'react'

// Number or text field with validation: the message appears after the first edit or blur.
export default function Field({ name, type, value, onChange, message, hint }) {
  const [touched, setTouched] = useState(false)
  const numeric = type === 'int' || type === 'long'
  const bad = touched && !!message
  const good = touched && !message && value.trim() !== ''
  return (
    <div className="ti-fld">
      <input
        id={`ti-${name}`} className={`ti-inp${bad ? ' bad' : ''}${good ? ' good' : ''}`}
        value={value} spellCheck={false} autoComplete="off" inputMode={numeric ? 'numeric' : 'text'}
        aria-label={name} aria-invalid={bad}
        onChange={e => { setTouched(true); onChange(e.target.value) }}
        onBlur={() => setTouched(true)}
      />
      <div className={`ti-vmsg${bad ? ' bad' : good ? ' ok' : ''}`} role={bad ? 'alert' : undefined}>
        {bad ? <><span className="ms">error</span>{message}</> : good ? <><span className="ms">check</span>Looks good</> : hint}
      </div>
    </div>
  )
}
