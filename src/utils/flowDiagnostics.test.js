import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  FLOW_DIAGNOSTICS_KEY, flowErrorDetails, observeFlowRuntime, readFlowDiagnostics, recordFlowDiagnostic,
} from './flowDiagnostics.js'

const previousWindow = globalThis.window
const previousDocument = globalThis.document
const storage = new Map()
globalThis.window = Object.assign(new EventTarget(), {
  localStorage: {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  },
})
globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible' })
after(() => {
  globalThis.window = previousWindow
  globalThis.document = previousDocument
})

test('retains the last 40 events across reads, including the visibility at failure', () => {
  storage.clear()
  for (let i = 0; i < 45; i++) recordFlowDiagnostic('open', { index: i })
  document.visibilityState = 'hidden'
  recordFlowDiagnostic('visibility')
  const events = readFlowDiagnostics()
  assert.equal(events.length, 40)
  assert.equal(events[0].index, 6)
  assert.equal(events.at(-1).visibility, 'hidden')
  assert.ok(Number.isFinite(Date.parse(events.at(-1).time)))
})

test('invalid or unavailable storage does not break view rendering', () => {
  storage.set(FLOW_DIAGNOSTICS_KEY, '{invalid')
  assert.deepEqual(readFlowDiagnostics(), [])
  recordFlowDiagnostic('recovered')
  assert.equal(readFlowDiagnostics()[0].event, 'recovered')
  const saved = window.localStorage
  window.localStorage = { getItem() { throw new Error('denied') }, setItem() { throw new Error('quota') } }
  try {
    assert.doesNotThrow(() => recordFlowDiagnostic('failure'))
    assert.deepEqual(readFlowDiagnostics(), [])
  } finally { window.localStorage = saved }
})

test('shared observers record failures once and release listeners after the last view closes', () => {
  storage.clear()
  const closeFirst = observeFlowRuntime()
  const closeSecond = observeFlowRuntime()
  closeFirst()
  closeFirst()
  window.dispatchEvent(Object.assign(new Event('error'), { error: new Error('synthetic render failure') }))
  window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: 'synthetic rejection' }))
  document.dispatchEvent(new Event('visibilitychange'))
  const events = readFlowDiagnostics()
  assert.equal(events.filter(entry => entry.event === 'window-error').length, 1)
  assert.equal(events.find(entry => entry.event === 'window-error').message, 'synthetic render failure')
  assert.equal(events.at(-2).event, 'unhandled-rejection')
  closeSecond()
  window.dispatchEvent(new Event('focus'))
  assert.equal(readFlowDiagnostics().length, events.length)
})

test('error details are bounded and support non-Error rejections', () => {
  assert.equal(flowErrorDetails('rejected').message, 'rejected')
  const details = flowErrorDetails({ message: 'x'.repeat(10000), stack: 'y'.repeat(10000) })
  assert.equal(details.message.length, 2000)
  assert.equal(details.stack.length, 6000)
})
