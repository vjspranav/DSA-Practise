import { useEffect, useMemo, useState } from 'react'
import ArrayChips from './ArrayChips'
import Field from './Field'
import GridInput from './GridInput'
import TreeBuilder from './TreeBuilder'
import { check, convertLines, errorCount, kindOf, parseText, validateItem } from './model'
import './inputs.css'

const HINTS = {
  array: 'Enter adds a chip · Backspace on empty removes · drag the grip to reorder · paste [1,2,3] or 1 2 3',
  lists: 'One linked list per row · Enter adds a node · paste [1,2,3] into a node',
  tree: 'Click a node to select it · the + slots add children · level order below',
  grid: '',
}
const FIELD_HINT = { int: 'Whole number', long: 'Whole number', string: 'Text' }

// Custom input for a problem that has `params`: one widget per parameter, the converted text the harness
// receives, and an "Edit as text" switch that falls back to the plain textarea (two-way).
// `text` / `onText` hold the converted text; `onValid(bool)` says whether Run this input may be used.
export default function TypedInput({ problem, text, onText, onValid, actions }) {
  const init = useMemo(() => parseText(problem, text), []) // eslint-disable-line react-hooks/exhaustive-deps
  const [mode, setMode] = useState(init.ok ? 'fields' : 'text')
  const [values, setValues] = useState(init.values)
  const [note, setNote] = useState(init.ok ? '' : `Showing the text: ${init.note}.`)
  const [copied, setCopied] = useState(false)

  const errs = check(problem, values)
  const bad = errorCount(errs)
  const lines = convertLines(problem, values)
  const converted = lines.map(l => l.text).join('\n')

  // Push the converted text up while the fields are valid (the text keeps its last valid value otherwise).
  useEffect(() => { if (mode === 'fields' && !bad && converted !== text) onText(converted) })
  const valid = mode === 'text' || bad === 0
  useEffect(() => { onValid?.(valid) }, [valid, onValid])
  useEffect(() => () => onValid?.(true), [onValid])
  useEffect(() => {
    if (!copied) return undefined
    const t = setTimeout(() => setCopied(false), 1600)
    return () => clearTimeout(t)
  }, [copied])

  const setOne = (name, v) => setValues(s => ({ ...s, [name]: v }))

  function toggle() {
    if (mode === 'fields') { setNote(''); setMode('text'); return }
    const r = parseText(problem, text)
    if (!r.ok) { setNote(`Can't read this as fields yet: ${r.note}. Fix the text to switch back.`); return }
    setValues(r.values); setNote(''); setMode('fields')
  }

  async function copy() {
    try { await navigator.clipboard.writeText(converted); setCopied(true) } catch { setNote('Copy is not available here. Select the text and copy it.') }
  }

  // Consecutive scalars share a grid row.
  const blocks = []
  for (const p of problem.params) {
    const kind = kindOf(p.type)
    const last = blocks[blocks.length - 1]
    if (kind === 'scalar' && last?.scalar) last.params.push(p)
    else blocks.push({ scalar: kind === 'scalar', params: [p] })
  }

  const widget = p => {
    const kind = kindOf(p.type)
    const v = values[p.name]
    const msg = errs[p.name]?.[0]
    if (kind === 'scalar') return <Field name={p.name} type={p.type} value={v} message={msg} hint={FIELD_HINT[p.type]} onChange={x => setOne(p.name, x)} />
    if (kind === 'array') return <ArrayChips items={v} label={p.name} onChange={x => setOne(p.name, x)} check={x => validateItem(p, x)} addLabel="" />
    if (kind === 'tree') return <TreeBuilder tokens={v} onChange={x => setOne(p.name, x)} />
    if (kind === 'grid') return <GridInput data={v} label={p.name} fixedCols={p.fixedCols} binary={p.type === 'char[][]' || !!p.binary} onChange={x => setOne(p.name, x)} />
    return <ListsInput lists={v} label={p.name} onChange={x => setOne(p.name, x)} />
  }
  const hintOf = p => (p.fixedCols ? `n rows of ${p.fixedCols} values` : HINTS[kindOf(p.type)])

  return (
    <div className="ti">
      <div className="ti-body">
        {mode === 'fields' ? blocks.map((b, bi) => (
          <div key={bi} className={b.scalar ? 'ti-fgrid' : 'ti-stack'}>
            {b.params.map(p => (
              <div key={p.name} className="ti-par">
                <div className="ti-pl">
                  <label className="pn" htmlFor={`ti-${p.name}`}>{p.name}</label>
                  <span className="pt">{p.type === 'tree' ? 'TreeNode' : p.type}</span>
                  {!b.scalar && hintOf(p) && <span className="ph">{hintOf(p)}</span>}
                </div>
                {widget(p)}
                {!b.scalar && errs[p.name] && <div className="ti-vmsg bad" role="alert"><span className="ms">error</span>{errs[p.name][0]}</div>}
              </div>
            ))}
          </div>
        )) : (
          <>
            <textarea className="ti-ta" value={text} spellCheck={false} aria-label="Custom input as text" onChange={e => onText(e.target.value)} />
            <div className="ti-hint">Raw text goes straight to the harness. Switching back parses it into fields again.</div>
          </>
        )}
        {note && <div className="ti-note" role="status"><span className="ms">info</span>{note}</div>}
      </div>

      {mode === 'fields' && (
        <div className="ti-prev">
          <div className="ph2">
            <span>Converted input</span><span>· what the harness receives</span><span className="sp" />
            <span className="ti-chip">{bad ? 'invalid' : `${converted.split('\n').length} line${converted.includes('\n') ? 's' : ''}`}</span>
            <button type="button" onClick={copy} disabled={!!bad}><span className="ms">{copied ? 'check' : 'content_copy'}</span>{copied ? 'Copied' : 'Copy'}</button>
          </div>
          {bad ? <div className="pb bad">Fix {bad} field{bad > 1 ? 's' : ''} to see the converted input.</div> : (
            <div className="pb" data-testid="ti-preview">
              {lines.map((l, i) => (
                <div key={i} className="ln"><i>{l.name}</i><span>{l.text}</span></div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="ti-actions">
        <label className="ti-tg">
          <button type="button" className={`ti-sw${mode === 'text' ? ' on' : ''}`} role="switch" aria-checked={mode === 'text'} aria-label="Edit as text" onClick={toggle} />
          Edit as text
        </label>
        <span className="sp" />
        <span className="ti-hint">Same input, either way</span>
        {actions}
      </div>
    </div>
  )
}

// list[]: one linked list per row, chips joined by arrows, a null tail.
function ListsInput({ lists, onChange, label }) {
  return (
    <div className="ti-stack">
      {lists.map((l, i) => (
        <div key={i} className="ti-llist">
          <span className="ln0">list {i + 1}</span>
          <ArrayChips items={l} arrows nullTail label={`${label} ${i + 1} node`} check={x => validateItem({ type: 'int' }, x)}
            onChange={x => onChange(lists.map((r, k) => (k === i ? x : r)))} />
          <button type="button" className="x" title="Remove list" aria-label={`Remove list ${i + 1}`}
            onClick={() => lists.length > 1 && onChange(lists.filter((_, k) => k !== i))}><span className="ms">delete</span></button>
        </div>
      ))}
      <div><button type="button" className="btn ghost sm" onClick={() => onChange([...lists, ['']])}><span className="ms">add</span>Add list</button></div>
    </div>
  )
}
