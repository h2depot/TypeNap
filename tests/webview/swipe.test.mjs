import test from 'node:test';
import assert from 'node:assert/strict';
import { wheelPixels, movePage, landedPage } from '../../src/InputEvent/swipeGesture.js';

test('normalizes pixel, line and page wheel units and rejects pinch/invalid packets', () => {
  assert.deepEqual(wheelPixels({ deltaX: 2, deltaMode: 0 }, 800), { x: 2, y: 0 });
  assert.deepEqual(wheelPixels({ deltaX: 2, deltaY: 1, deltaMode: 1 }, 800), { x: 32, y: 16 });
  assert.deepEqual(wheelPixels({ deltaX: 1, deltaMode: 2 }, 800), { x: 800, y: 0 });
  for (const packet of [{ deltaX: NaN }, { deltaX: Infinity }, { deltaX: 1, deltaMode: 3 }, { deltaX: 1, ctrlKey: true }]) {
    assert.equal(wheelPixels(packet, 800), null);
  }
});

test('small deltas accumulate, can reverse, and settle by visible page width', () => {
  let position = 0;
  for (let i = 0; i < 40; i++) position = movePage(position, 10, 1000, 0);
  assert.ok(Math.abs(position - .4) < .001);
  assert.equal(landedPage(position), 0);
  position = movePage(position, 200, 1000, 0);
  assert.equal(landedPage(position), 1);
  position = movePage(position, -600, 1000, 0);
  assert.ok(Math.abs(position) < .001);
  assert.equal(landedPage(position), 0);
});

test('one wheel sequence reaches at most a neighbor and never wraps', () => {
  assert.equal(movePage(0, -2000, 1000, 0), 0);
  assert.equal(movePage(0, 3000, 1000, 0), 1);
  assert.equal(movePage(1, 3000, 1000, 1), 2);
  assert.equal(movePage(2, 1000, 1000, 2), 2);
  assert.equal(movePage(1, -3000, 1000, 1), 0);
  assert.equal(movePage(1, 500, 0, 1), 1);
});
