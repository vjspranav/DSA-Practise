import { useEffect, useMemo, useRef, useState } from 'react'
import { isInt, treeFromTokens, treeToTokens } from './model'

const GX = 50, GY = 66, R = 19, PAD = 34

const nodeAt = (root, path) => {
  let n = root
  for (const c of path) { if (!n) return null; n = c === 'l' ? n.l : n.r }
  return n ?? null
}
const clone = n => (n ? { v: n.v, ...(n.l ? { l: clone(n.l) } : {}), ...(n.r ? { r: clone(n.r) } : {}) } : null)
const count = n => (n ? 1 + count(n.l) + count(n.r) : 0)
const maxVal = n => (n ? Math.max(isInt(n.v) ? Number(n.v) : -1, maxVal(n.l), maxVal(n.r)) : -1)

// Walk in order so every node and every empty child slot gets its own column.
function layout(root) {
  const items = []
  const walk = (n, d, par, side, path) => {
    if (!n) { items.push({ ghost: true, par, side, d, path }); return }
    const it = { n, d, par, path }
    walk(n.l, d + 1, it, 'l', `${path}l`)
    items.push(it)
    walk(n.r, d + 1, it, 'r', `${path}r`)
  }
  if (root) walk(root, 0, null, null, '')
  else items.push({ ghost: true, par: null, side: 'root', d: 0, path: '' })
  items.forEach((it, i) => { it.x = PAD + i * GX; it.y = 30 + it.d * GY })
  return items
}

// Binary tree builder: click a node to select it, the dashed + slots add children, level order shows live.
// `tokens` is the level-order array ('null' for a missing child) and is what changes upward.
export default function TreeBuilder({ tokens, onChange }) {
  const root = useMemo(() => treeFromTokens(tokens), [tokens])
  const [sel, setSel] = useState('')
  const focusBar = useRef(false)
  const barInput = useRef(null)
  const selNode = nodeAt(root, sel) ? sel : ''
  const cur = root ? nodeAt(root, selNode) : null

  useEffect(() => {
    if (focusBar.current && barInput.current) { barInput.current.focus(); barInput.current.select() }
    focusBar.current = false
  })

  const commit = next => onChange(treeToTokens(next))
  const edit = fn => { const r = clone(root); commit(fn(r) ?? r) }
  const pick = (path, focus = true) => { focusBar.current = focus; setSel(path) }

  const addChild = (parentPath, side) => {
    const v = String(maxVal(root) + 1)
    if (side === 'root') { commit({ v: '1' }); pick('', false); return }
    edit(r => { nodeAt(r, parentPath)[side] = { v } })
    pick(`${parentPath}${side}`)
  }
  const del = path => {
    if (path === '') { commit(null); setSel(''); return }
    edit(r => { const p = nodeAt(r, path.slice(0, -1)); delete p[path.at(-1)] })
    setSel(path.slice(0, -1))
  }
  const setVal = v => edit(r => { nodeAt(r, selNode).v = v.replace(/[^\d-]/g, '') })

  const items = layout(root)
  const maxd = Math.max(...items.map(i => i.d))
  const W = PAD * 2 + (items.length - 1) * GX
  const vw = Math.max(W, 380)
  const H = 60 + maxd * GY

  return (
    <div className="ti-tree">
      <div className="ti-canvas dots">
        <svg viewBox={`0 0 ${vw} ${H}`} style={{ maxWidth: vw, margin: '0 auto' }} role="group" aria-label="Binary tree">
          <g>
            {items.filter(it => it.par).map(it => {
              const p = it.par
              const dx = it.x - p.x, dy = it.y - p.y, L = Math.hypot(dx, dy)
              const r = it.ghost ? 14 : R
              return <line key={`${it.path}-${it.side ?? ''}-e`} className={`ti-te${it.ghost ? ' g' : ''}`}
                x1={p.x + dx / L * R} y1={p.y + dy / L * R} x2={it.x - dx / L * r} y2={it.y - dy / L * r} />
            })}
          </g>
          <g>
            {items.map(it => {
              if (it.ghost) {
                const side = it.side
                const name = side === 'root' ? 'root' : side === 'l' ? 'left child' : 'right child'
                const parentPath = it.par ? it.par.path : ''
                const fire = () => addChild(parentPath, side)
                return (
                  <g key={`${parentPath}-${side}-g`} className="ti-gh" tabIndex={0} role="button" aria-label={`Add ${name}${it.par ? ` of ${it.par.n.v}` : ''}`}
                    onClick={fire} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fire() } }}>
                    <circle cx={it.x} cy={it.y} r={14} />
                    <path d={`M${it.x - 5} ${it.y}h10M${it.x} ${it.y - 5}v10`} />
                    <title>{`Add ${name}`}</title>
                  </g>
                )
              }
              const n = it.n
              const bad = !isInt(n.v)
              return (
                <g key={`${it.path}-n`} className={`ti-tn${it.path === selNode ? ' sel' : ''}${bad ? ' badn' : ''}`} tabIndex={0} role="button"
                  aria-label={`Node ${n.v || 'empty'}`} aria-pressed={it.path === selNode}
                  onClick={() => pick(it.path)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(it.path) }
                    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); del(it.path) }
                  }}>
                  <circle cx={it.x} cy={it.y} r={R} />
                  <text x={it.x} y={it.y}>{n.v.length > 4 ? `${n.v.slice(0, 3)}…` : n.v || '?'}</text>
                  <title>Click to select and edit</title>
                </g>
              )
            })}
          </g>
        </svg>
      </div>

      <div className="ti-selbar">
        {!cur ? <span className="lbl">Empty tree. Click the + slot to add a root.</span> : (
          <>
            <span className="lbl">Selected value</span>
            <input ref={barInput} className={`ti-inp sm${isInt(cur.v) ? '' : ' bad'}`} value={cur.v} inputMode="numeric" spellCheck={false}
              aria-label="Selected node value" onChange={e => setVal(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
            <button type="button" className="btn ghost sm" disabled={!!cur.l} onClick={() => addChild(selNode, 'l')}><span className="ms">add</span>Left child</button>
            <button type="button" className="btn ghost sm" disabled={!!cur.r} onClick={() => addChild(selNode, 'r')}><span className="ms">add</span>Right child</button>
            <span className="sp" />
            <span className="ti-hint">{count(cur)} node{count(cur) === 1 ? '' : 's'} in this subtree</span>
            <button type="button" className="btn ghost sm danger" onClick={() => del(selNode)}><span className="ms">delete</span>Delete subtree</button>
          </>
        )}
      </div>

      <div className="ti-lvl" aria-label="Level order">
        <span className="ti-hint">Level order</span>
        {tokens.length ? tokens.map((v, i) => (
          <span key={i} className={`cell${v === 'null' ? ' n' : ''}`}>{v}<i>{i}</i></span>
        )) : <span className="ti-hint">empty tree</span>}
      </div>
    </div>
  )
}
