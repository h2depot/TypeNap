import assert from 'node:assert/strict';
import test from 'node:test';
import { getPageFlow, getPageTextOffset, normalizePageDirection } from './pageFlow.js';

test('sheets progress down or left with no overlaps and reachable document bounds', () => {
    for (const direction of ['down', 'left']) {
        const flow = getPageFlow({ width: 600, height: 800, pages: 4, direction });
        assert.deepEqual(flow.pagePosition(0), { right: 0, top: 0 });
        const last = flow.pagePosition(3);
        assert.equal(last.right + 600, flow.width);
        assert.equal(last.top + 800, flow.height);
        assert.deepEqual(flow.pagePosition(1), direction === 'down'
            ? { right: 0, top: 832 } : { right: 632, top: 0 });
    }
});

test('both writing modes put the first line of page two at its physical sheet origin', () => {
    const config = { width: 600, height: 800, capacity: 20, lineHeight: 24 };
    for (const isVertical of [false, true]) {
        for (const direction of ['down', 'left']) {
            const natural = isVertical ? { x: -480, y: 0 } : { x: 0, y: 480 };
            const offset = getPageTextOffset(1, { ...config, direction, isVertical });
            assert.deepEqual({ x: natural.x + offset.x, y: natural.y + offset.y },
                direction === 'down' ? { x: 0, y: 832 } : { x: -632, y: 0 });
        }
    }
});

test('missing or invalid direction uses the established editor default', () => {
    assert.equal(normalizePageDirection(undefined), 'down');
    assert.equal(normalizePageDirection('invalid', 'left'), 'left');
    assert.equal(normalizePageDirection('down', 'left'), 'down');
});
