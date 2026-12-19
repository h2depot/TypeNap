// Keep the last failure across restarts without storing graph contents or names.
export const FLOW_DIAGNOSTICS_KEY = 'typenap.flow-diagnostics.v1'
const limit = 40
let users = 0
let dispose

export function readFlowDiagnostics() {
  try {
    const entries = JSON.parse(window.localStorage.getItem(FLOW_DIAGNOSTICS_KEY))
    return Array.isArray(entries) ? entries.slice(-limit) : []
  } catch { return [] }
}

export function recordFlowDiagnostic(event, details = {}) {
  try {
    const entries = readFlowDiagnostics()
    entries.push({ time: new Date().toISOString(), event, visibility: document.visibilityState, ...details })
    window.localStorage.setItem(FLOW_DIAGNOSTICS_KEY, JSON.stringify(entries.slice(-limit)))
  } catch { /* Diagnostics must never prevent opening a view. */ }
}

export function flowErrorDetails(error) {
  return {
    message: String(error?.message ?? error).slice(0, 2000),
    stack: typeof error?.stack === 'string' ? error.stack.slice(0, 6000) : undefined,
  }
}

export function observeFlowRuntime() {
  if (users++ === 0) {
    const visibility = () => recordFlowDiagnostic('visibility')
    const focus = () => recordFlowDiagnostic('focus')
    const error = event => recordFlowDiagnostic('window-error', flowErrorDetails(event.error ?? event.message))
    const rejection = event => recordFlowDiagnostic('unhandled-rejection', flowErrorDetails(event.reason))
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('focus', focus)
    window.addEventListener('error', error)
    window.addEventListener('unhandledrejection', rejection)
    recordFlowDiagnostic('observe-start')
    dispose = () => {
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('focus', focus)
      window.removeEventListener('error', error)
      window.removeEventListener('unhandledrejection', rejection)
    }
  }
  let disposed = false
  return () => {
    if (disposed) return
    disposed = true
    if (--users === 0) dispose()
  }
}
