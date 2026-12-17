import test from 'node:test'
import assert from 'node:assert/strict'
import { navigationMaxWidth, navigationWidth, dragNavigationWidth } from './navigationSizing.js'

test('limits navigation while retaining 560px for content and 10px for the handle', () => {
  assert.equal(navigationMaxWidth(900), 330)
  assert.equal(navigationMaxWidth(1200), 420)
  assert.equal(navigationMaxWidth(2400), 420)
  for (let available = 770; available <= 3000; available += 17) {
    const maximum = navigationMaxWidth(available)
    assert.ok(maximum <= available * .4)
    assert.ok(available - maximum - 10 >= 560)
  }
})

test('narrow windows temporarily constrain width without losing the preference', () => {
  const preference = { width: 400, collapsed: false }
  assert.equal(navigationWidth(preference, navigationMaxWidth(900)), 330)
  assert.equal(navigationWidth(preference, navigationMaxWidth(700)), 48)
  assert.equal(navigationWidth(preference, navigationMaxWidth(1200)), 400)
  assert.equal(navigationWidth({ ...preference, collapsed: true }, 420), 48)
})

test('snap thresholds tolerate hand movement and never expose a cramped intermediate width', () => {
  assert.deepEqual(dragNavigationWidth(130, false, 420), { collapsed: false, width: 200 })
  assert.equal(dragNavigationWidth(119, false, 420).collapsed, true)
  assert.equal(dragNavigationWidth(150, true, 420).collapsed, true)
  assert.deepEqual(dragNavigationWidth(160, true, 420), { collapsed: false, width: 200 })
  assert.equal(dragNavigationWidth(900, false, 330).width, 330)
  assert.equal(dragNavigationWidth(300, false, 130).collapsed, true)
})
