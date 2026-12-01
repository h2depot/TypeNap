import assert from 'node:assert/strict';
import test from 'node:test';
import { getVisiblePage } from './visiblePage.js';

const rect = (left, top, width = 600, height = 800) => ({ left, top, right: left + width, bottom: top + height });

test('downward scrolling reports the most visible sheet rather than the first or caret page', () => {
    const pages = [
        { page: 1, rect: rect(0, -700) },
        { page: 2, rect: rect(0, 132) },
        { page: 3, rect: rect(0, 964) },
    ];
    assert.equal(getVisiblePage(rect(0, 0, 600, 600), pages), 2);
});

test('leftward page progression uses physical visibility regardless of RTL scroll offsets', () => {
    const pages = [
        { page: 1, rect: rect(700, 0) },
        { page: 2, rect: rect(68, 0) },
        { page: 3, rect: rect(-564, 0) },
    ];
    assert.equal(getVisiblePage(rect(0, 0, 700, 800), pages), 2);
});

test('when sheets occupy the same area the nearer sheet wins', () => {
    const pages = [
        { page: 1, rect: rect(-400, 0, 900, 200) },
        { page: 2, rect: rect(500, 0, 200, 500) },
    ];
    assert.equal(getVisiblePage(rect(0, 0, 700, 500), pages), 2);
});

test('empty or temporarily unmeasured viewports safely start on page one', () => {
    assert.equal(getVisiblePage(rect(0, 0), []), 1);
    assert.equal(getVisiblePage(rect(0, 0, 0, 0), [{ page: 3, rect: rect(0, 0) }]), 1);
    assert.equal(getVisiblePage(rect(0, 0), [{ page: 1, rect: rect(0, 0) }]), 1);
});
