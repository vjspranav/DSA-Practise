import { useEffect, useRef } from 'react'
import { isInt } from './model'

// int[][] / char[][]: a cell grid with add and remove for rows and columns. When the grid holds only
// 0 and 1 (a char grid, or `binary`), cells toggle on click.
export default function GridInput({ data, onChange, binary = false, fixedCols = 0, label = 'grid' }) {
  const rows = data.length
  const cols = data[0]?.length ?? 0
  const toggle = binary && data.every(r => r.every(v => v === '0' || v === '1'))
  const root = useRef(null)
  const focusAt = useRef(null)

  useEffect(() => {
    if (!focusAt.current) return
    const [r, c] = focusAt.current
    focusAt.current = null
    const cell = root.current?.querySelectorAll('tr')[r + 1]?.querySelectorAll('input,button.ti-gc')[c]
    cell?.focus()
  })

  const set = (next, focus = null) => { focusAt.current = focus; onChange(next) }
  const blank = toggle ? '0' : ''
  const setCell = (r, c, v) => set(data.map((row, i) => (i === r ? row.map((x, j) => (j === c ? v : x)) : row)))
  const go = (e, r, c, dr, dc) => {
    const q = root.current?.querySelectorAll('tr')[r + 1 + dr]?.querySelectorAll('input,button.ti-gc')[c + dc]
    if (!q) return false
    e.preventDefault(); q.focus(); q.select?.()
    return true
  }

  return (
    <div ref={root}>
      <div className="ti-gwrap">
        <table className="ti-g">
          <thead>
            <tr>
              <th />
              {Array.from({ length: cols }, (_, c) => (
                <th key={c}>
                  {fixedCols ? <span>{c}</span> : (
                    <button type="button" title={`Remove column ${c}`} aria-label={`Remove column ${c}`}
                      onClick={() => cols > 1 && set(data.map(r => r.filter((_, j) => j !== c)))}><span className="ms">close</span></button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((row, r) => (
              <tr key={r}>
                <th>
                  <button type="button" title={`Remove row ${r}`} aria-label={`Remove row ${r}`}
                    onClick={() => rows > 1 && set(data.filter((_, i) => i !== r))}><span className="ms">close</span></button>
                </th>
                {row.map((v, c) => (
                  <td key={c}>
                    {toggle ? (
                      <button type="button" className={`ti-gc b${v === '1' ? ' on' : ''}`} aria-pressed={v === '1'} aria-label={`cell ${r},${c}`}
                        onClick={() => setCell(r, c, v === '1' ? '0' : '1')}
                        onKeyDown={e => {
                          if (e.key === 'ArrowDown') go(e, r, c, 1, 0)
                          else if (e.key === 'ArrowUp') go(e, r, c, -1, 0)
                          else if (e.key === 'ArrowLeft') go(e, r, c, 0, -1)
                          else if (e.key === 'ArrowRight') go(e, r, c, 0, 1)
                        }}>{v}</button>
                    ) : (
                      <input className={`ti-gc${isInt(v) ? '' : ' bad'}`} value={v} inputMode="numeric" spellCheck={false} aria-label={`cell ${r},${c}`}
                        onChange={e => setCell(r, c, e.target.value)}
                        onKeyDown={e => {
                          const el = e.currentTarget
                          if (e.key === 'Enter') {
                            if (r === rows - 1) { e.preventDefault(); set([...data, Array(cols).fill(blank)], [r + 1, c]) } else go(e, r, c, 1, 0)
                          } else if (e.key === 'ArrowDown') go(e, r, c, 1, 0)
                          else if (e.key === 'ArrowUp') go(e, r, c, -1, 0)
                          else if (e.key === 'ArrowLeft' && el.selectionStart === 0) go(e, r, c, 0, -1)
                          else if (e.key === 'ArrowRight' && el.selectionEnd === el.value.length) go(e, r, c, 0, 1)
                        }} />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="ti-gtools">
        <button type="button" className="btn ghost sm" aria-label={`Add row to ${label}`} onClick={() => set([...data, Array(cols).fill(blank)], [rows, 0])}>
          <span className="ms">add</span>Row
        </button>
        {!fixedCols && (
          <button type="button" className="btn ghost sm" aria-label={`Add column to ${label}`} onClick={() => set(data.map(r => [...r, blank]))}>
            <span className="ms">add</span>Column
          </button>
        )}
        <span className="ti-hint">
          {toggle ? `Click a cell to toggle 0 / 1 · ${rows} × ${cols}` : fixedCols ? `Each row has ${fixedCols} values · Enter on the last row adds one` : `${rows} × ${cols} · Enter on the last row adds a row`}
        </span>
      </div>
    </div>
  )
}
