import { useState, useCallback, useRef } from 'react'
import { PROBLEMS } from '../data/problems'
import { entryValue } from '../sync/merge'
import { now } from '../foundations/time'
import { notifyStorage } from '../sync/notify'

const CODE_KEY   = 'dsa-code'
const STATUS_KEY = 'dsa-status'

function readJSON(key) {
  try { return JSON.parse(localStorage.getItem(key)) ?? {} }
  catch { return {} }
}

export function usePracticeStore() {
  const [statusMap, setStatusMap] = useState(() => readJSON(STATUS_KEY))
  const codeMapRef  = useRef(readJSON(CODE_KEY))
  const debounceRef = useRef({})
  const [, rerender] = useState(0)   // code lives in a ref (saved debounced); bump so the editor's value prop follows it

  const getCode = useCallback((problemId, lang) => {
    const saved = entryValue(codeMapRef.current[problemId])?.[lang]
    if (saved !== undefined) return saved
    const p = PROBLEMS.find(x => x.id === problemId)
    return p?.[`${lang}Starter`] ?? ''
  }, [])

  const saveCode = useCallback((problemId, lang, code) => {
    codeMapRef.current = {
      ...codeMapRef.current,
      [problemId]: { v: { ...entryValue(codeMapRef.current[problemId]), [lang]: code }, at: now() },
    }
    rerender(n => n + 1)
    clearTimeout(debounceRef.current[problemId])
    debounceRef.current[problemId] = setTimeout(() => {
      localStorage.setItem(CODE_KEY, JSON.stringify(codeMapRef.current))
      notifyStorage()
    }, 500)
  }, [])

  const getStatus = useCallback((problemId) =>
    entryValue(statusMap[problemId]) ?? null,
  [statusMap])

  const setStatus = useCallback((problemId, newStatus) => {
    setStatusMap(prev => {
      const next = { ...prev, [problemId]: { v: newStatus, at: now() } }
      localStorage.setItem(STATUS_KEY, JSON.stringify(next))
      notifyStorage()
      return next
    })
  }, [])

  return { getCode, saveCode, getStatus, setStatus }
}
