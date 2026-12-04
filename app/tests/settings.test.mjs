import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_SETTINGS, loadSettings, saveSettings, editorOptions } from '../src/settings/settings.js'

function mem(init = {}) {
  const m = { ...init }
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v) }, m }
}

test('migrates theme', () => {
  const s = loadSettings(mem({ 'dsa-foundations': '{"theme":"dark"}' }))
  assert.equal(s.theme, 'dark')
})

test('defaults', () => {
  assert.deepEqual(loadSettings(mem()), DEFAULT_SETTINGS)
})

test('fills missing fields', () => {
  const s = loadSettings(mem({ 'dsa-settings': '{"v":1,"theme":"light"}' }))
  assert.equal(s.theme, 'light')
  assert.equal(s.acceptKey, 'enter')
  assert.equal(s.autocomplete, true)
})

test('dsa-settings wins over foundations theme', () => {
  const s = loadSettings(mem({ 'dsa-settings': '{"v":1,"theme":"light"}', 'dsa-foundations': '{"theme":"dark"}' }))
  assert.equal(s.theme, 'light')
})

test('corrupt storage falls back to defaults', () => {
  assert.deepEqual(loadSettings(mem({ 'dsa-settings': '{nope' })), DEFAULT_SETTINGS)
})

test('save round-trips', () => {
  const st = mem()
  saveSettings(st, { ...DEFAULT_SETTINGS, theme: 'dark', fontSize: 16 })
  const s = loadSettings(st)
  assert.equal(s.theme, 'dark')
  assert.equal(s.fontSize, 16)
})

test('editor options for enter', () => {
  const o = editorOptions({ ...DEFAULT_SETTINGS, acceptKey: 'enter' })
  assert.equal(o.acceptSuggestionOnEnter, 'on')
  assert.equal(o.tabCompletion, 'off')
})

test('editor options for tab', () => {
  const o = editorOptions({ ...DEFAULT_SETTINGS, acceptKey: 'tab' })
  assert.equal(o.acceptSuggestionOnEnter, 'off')
  assert.equal(o.tabCompletion, 'on')
})

test('autocomplete off', () => {
  assert.equal(editorOptions({ ...DEFAULT_SETTINGS, autocomplete: false }).quickSuggestions, false)
})
