// Settings: one synced key, `dsa-settings`. Pure: the storage object is passed in.
export const SETTINGS_KEY = 'dsa-settings'
const FOUNDATIONS_KEY = 'dsa-foundations'

export const DEFAULT_SETTINGS = {
  v: 1,
  theme: 'system',
  fontSize: 13.5,
  autocomplete: true,
  acceptKey: 'enter',
  tracks: [{ id: 'cpp', show: true, opens: 'learn' }, { id: 'rust', show: true }],
  goals: [],
}

const THEMES = ['light', 'dark', 'system']

function readJson(storage, key) {
  try { return JSON.parse(storage.getItem(key)) } catch { return null }
}

const clone = v => JSON.parse(JSON.stringify(v))

export function loadSettings(storage) {
  const saved = readJson(storage, SETTINGS_KEY)
  const out = clone(DEFAULT_SETTINGS)
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
    for (const k of Object.keys(DEFAULT_SETTINGS)) if (saved[k] !== undefined && saved[k] !== null) out[k] = saved[k]
    if (!THEMES.includes(out.theme)) out.theme = DEFAULT_SETTINGS.theme
    if (!Array.isArray(out.tracks)) out.tracks = clone(DEFAULT_SETTINGS.tracks)
    if (!Array.isArray(out.goals)) out.goals = []
    if (out.acceptKey !== 'tab') out.acceptKey = 'enter'
    if (typeof out.autocomplete !== 'boolean') out.autocomplete = true
    if (typeof out.fontSize !== 'number' || !(out.fontSize > 0)) out.fontSize = DEFAULT_SETTINGS.fontSize
  } else {
    // First load of settings: carry over the theme the old foundations store held.
    const old = readJson(storage, FOUNDATIONS_KEY)?.theme
    if (old === 'light' || old === 'dark') out.theme = old
  }
  return out
}

export function saveSettings(storage, settings) {
  try { storage.setItem(SETTINGS_KEY, JSON.stringify(settings)) } catch { /* storage full or blocked */ }
}

export function editorOptions(settings) {
  const tab = settings.acceptKey === 'tab'
  return {
    fontSize: settings.fontSize,
    quickSuggestions: settings.autocomplete ? { other: true, comments: false, strings: false } : false,
    acceptSuggestionOnEnter: tab ? 'off' : 'on',
    tabCompletion: tab ? 'on' : 'off',
  }
}
