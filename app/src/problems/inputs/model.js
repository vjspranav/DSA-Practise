// Typed custom input: the pure model behind the widgets (no React).
//
// A problem lists its parameters: params: [{ name, type }], and optionally layout: ['a', 'b c'] (the lines of
// the text its harness reads; each entry is one line, names separated by spaces, `#name` is the length of
// the array `name`). Without a layout every parameter is one line, in order.
//
// Widget values by type:
//   int / long / string      string
//   int[] long[] char[] string[]   string[]
//   int[][] char[][] list[]  string[][]   (rows; for list[] each row is one list)
//   tree                     string[]     (level order, 'null' for a missing child)
//
// parseText(problem, text) -> { ok, values, note }     text -> widget values
// convert(problem, values)  -> text                    widget values -> the text the harness reads
// check(problem, values)    -> { [name]: string[] }    validation messages (empty object = valid)

export const isInt = v => /^-?\d+$/.test(String(v).trim())
export const NULLISH = /^(null|none|#)$/i

// Splits pasted text such as "[1, 2, 3]", "1 2 3", '["a","b"]' into items.
export const toks = t => String(t ?? '').split(/[\s,;[\]"']+/).filter(Boolean)

export function kindOf(type) {
  if (type === 'tree') return 'tree'
  if (type === 'list[]') return 'lists'
  if (type.endsWith('[][]')) return 'grid'
  if (type.endsWith('[]')) return 'array'
  return 'scalar'
}
const BLOCK = kind => kind === 'grid' || kind === 'lists'

export const layoutOf = problem => problem.layout ?? problem.params.map(p => p.name)
const paramOf = (problem, name) => problem.params.find(p => p.name === name)

export const hasInputs = problem => Array.isArray(problem?.params) && problem.params.length > 0

// A tree token list in canonical form: level order without trailing nulls.
export function canonTree(tokens) {
  const root = treeFromTokens(tokens)
  return treeToTokens(root)
}
export function treeFromTokens(tokens) {
  const t = tokens.map(x => (NULLISH.test(String(x).trim()) ? null : String(x).trim()))
  if (!t.length || t[0] === null) return null
  const root = { v: t[0] }
  const q = [root]
  let i = 1
  while (q.length && i < t.length) {
    const n = q.shift()
    const l = t[i++]
    if (l !== null && l !== undefined) { n.l = { v: l }; q.push(n.l) }
    if (i < t.length) {
      const r = t[i++]
      if (r !== null && r !== undefined) { n.r = { v: r }; q.push(n.r) }
    }
  }
  return root
}
export function treeToTokens(root) {
  const out = []
  if (!root) return out
  const q = [root]
  while (q.length) {
    const n = q.shift()
    if (!n) { out.push('null'); continue }
    out.push(String(n.v))
    q.push(n.l || null, n.r || null)
  }
  while (out.length && out[out.length - 1] === 'null') out.pop()
  return out
}

function parseBlock(param, lines) {
  const rows = lines.map(l => l.trim()).filter(Boolean).map(l => {
    const k = toks(l)
    // char grids may be typed as "10100" without separators
    return param.type === 'char[][]' && k.length === 1 && k[0].length > 1 ? [...k[0]] : k
  })
  return rows
}

function parseOne(param, line) {
  const kind = kindOf(param.type)
  if (kind === 'array') return toks(line)
  if (kind === 'tree') return canonTree(toks(line))
  return String(line ?? '').trim()
}

export function emptyValue(param) {
  const kind = kindOf(param.type)
  if (kind === 'scalar') return ''
  if (kind === 'grid' || kind === 'lists') return param.type === 'char[][]' ? [['0']] : [['']]
  return []
}

export function parseText(problem, text) {
  const lines = String(text ?? '').replace(/\r/g, '').trim().split('\n')
  const values = {}
  for (const p of problem.params) values[p.name] = emptyValue(p)
  let li = 0
  for (const entry of layoutOf(problem)) {
    const names = entry.split(' ')
    const single = names.length === 1 && !names[0].startsWith('#')
    if (single) {
      const p = paramOf(problem, names[0])
      if (BLOCK(kindOf(p.type))) {
        const rest = lines.slice(li)
        const rows = parseBlock(p, rest)
        if (!rows.length) return { ok: false, values, note: `Expected rows for ${p.name}` }
        values[p.name] = rows
        li = lines.length
      } else {
        if (li >= lines.length) return { ok: false, values, note: `Missing line for ${p.name}` }
        values[p.name] = parseOne(p, lines[li++])
      }
    } else {
      if (li >= lines.length) return { ok: false, values, note: `Missing line "${entry.replace(/#/g, '')}"` }
      const parts = lines[li++].trim().split(/\s+/).filter(Boolean)
      if (parts.length !== names.length) return { ok: false, values, note: `Line ${li} should have ${names.length} values` }
      names.forEach((n, i) => { if (!n.startsWith('#')) values[n] = parts[i] })
    }
  }
  if (li < lines.length && lines.slice(li).some(l => l.trim())) return { ok: false, values, note: 'Extra lines at the end' }
  return { ok: true, values, note: '' }
}

export function formatValue(param, v) {
  const kind = kindOf(param.type)
  if (kind === 'scalar') return String(v ?? '').trim()
  if (kind === 'tree') {
    const t = treeToTokens(treeFromTokens(v ?? []))
    return t.length ? t.join(' ') : 'null'
  }
  if (kind === 'array') return (v ?? []).map(x => String(x).trim()).join(' ')
  return (v ?? []).map(r => r.map(x => String(x).trim()).join(' ')).join('\n')
}

// One entry per layout line, for the preview ({ name, text }).
export function convertLines(problem, values) {
  return layoutOf(problem).map(entry => {
    const names = entry.split(' ')
    if (names.length === 1 && !names[0].startsWith('#')) {
      const p = paramOf(problem, names[0])
      return { name: p.name, text: formatValue(p, values[p.name]) }
    }
    return {
      name: names.filter(n => !n.startsWith('#')).join(' '),
      text: names.map(n => (n.startsWith('#') ? String((values[n.slice(1)] ?? []).length) : String(values[n] ?? '').trim())).join(' '),
    }
  })
}
export const convert = (problem, values) => convertLines(problem, values).map(l => l.text).join('\n')

// ---- validation -------------------------------------------------------------------------------

export function validateItem(param, v) {
  const s = String(v ?? '')
  const base = param.type.replace(/\[\]/g, '')
  if (base === 'int' || base === 'long') {
    if (s.trim() === '') return 'Required'
    return isInt(s) ? null : 'Whole numbers only'
  }
  if (base === 'char') {
    if (s.trim() === '') return 'Required'
    if (param.type === 'char[][]') return s === '0' || s === '1' ? null : "Cells are '0' or '1'"
    if (toks(s).length !== 1 || [...s.trim()].length !== 1) return 'One character'
    return null
  }
  if (base === 'string') {
    if (s.trim() === '') return 'Required'
    if (/["'\\\n]/.test(s)) return 'Quotes and backslashes are not supported'
    return null
  }
  return null
}

export function validateTree(tokens) {
  const bad = []
  for (const t of tokens) {
    if (NULLISH.test(String(t).trim())) continue
    if (!isInt(t)) { bad.push('Node values must be whole numbers'); break }
    if (Number(t) < 0) { bad.push('Node values must be 0 or more (-1 means "no node" in the harness)'); break }
  }
  return bad
}

export function validateParam(param, v) {
  const kind = kindOf(param.type)
  const out = []
  if (kind === 'scalar') {
    const m = validateItem(param, v)
    if (m) out.push(m)
  } else if (kind === 'array') {
    if (!v.length) out.push('Add at least one value')
    const m = v.map(x => validateItem(param, x)).find(Boolean)
    if (m) out.push(m)
  } else if (kind === 'tree') {
    out.push(...validateTree(v))
  } else {
    if (!v.length) out.push('Add at least one row')
    if (kind === 'lists') {
      if (v.some(r => !r.length)) out.push('A list cannot be empty')
    } else {
      const w = v[0]?.length ?? 0
      if (!w) out.push('Add at least one column')
      if (v.some(r => r.length !== w)) out.push('Rows must all have the same length')
      if (param.fixedCols && w !== param.fixedCols) out.push(`Each row needs exactly ${param.fixedCols} values`)
    }
    const item = kind === 'lists' ? { type: 'int' } : param
    const m = v.flat().map(x => validateItem(item, x)).find(Boolean)
    if (m) out.push(m)
  }
  return out
}

export function check(problem, values) {
  const errs = {}
  for (const p of problem.params) {
    const e = validateParam(p, values[p.name] ?? emptyValue(p))
    if (e.length) errs[p.name] = e
  }
  return errs
}

export const errorCount = errs => Object.keys(errs).length
