// Store writers call this after saving to localStorage; the sync hook listens and pushes after a short wait.
export function notifyStorage() {
  try { window.dispatchEvent(new Event('dsa-storage')) } catch { /* no window */ }
}
