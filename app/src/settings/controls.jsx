// Small pieces shared by the Settings sections: a row with a plain explanation, a segmented option group, a switch.
export function Row({ title, desc, children }) {
  return (
    <div className="st-row">
      <div className="st-tx"><b>{title}</b><span>{desc}</span></div>
      <div className="st-ctl">{children}</div>
    </div>
  )
}

// options: [[value, label, recommended?]]. A radio group, so it reads as one control to a screen reader.
export function Opts({ label, value, options, onPick }) {
  return (
    <div className="st-opts" role="radiogroup" aria-label={label}>
      {options.map(([v, l, rec]) => (
        <button key={String(v)} role="radio" aria-checked={value === v} className={`st-opt${value === v ? ' on' : ''}`} onClick={() => onPick(v)}>
          {l}{rec && <small>recommended</small>}
        </button>
      ))}
    </div>
  )
}

export function Switch({ label, on, onChange }) {
  return <button className={`st-sw${on ? ' on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />
}
