import assert from 'node:assert/strict';
import test from 'node:test';
import { hasHorizontalWorkScroll } from './workScrollGestures.js';

function surface({ width = 900, overflowX = 'auto', scrollLeft = 0, work = true } = {}) {
    const root = { scrollWidth: 600, clientWidth: 600 };
    const viewport = { scrollWidth: width, clientWidth: 600, overflowX, scrollLeft, parentElement: root };
    const text = { scrollWidth: 100, clientWidth: 100, parentElement: viewport,
        closest: () => work ? root : null };
    return { text, viewport, root };
}
const getStyle = (element) => ({ overflowX: element.overflowX ?? 'visible' });

test('inline Story editors reserve horizontal scrolling within their own host', () => {
    const { text, root } = surface();
    text.closest = selector => selector === '[data-document-editor-host]' ? root : null;
    assert.equal(hasHorizontalWorkScroll(text, getStyle), true);
    text.parentElement = root;
    root.parentElement = { scrollWidth: 2000, clientWidth: 600, overflowX: 'auto' };
    assert.equal(hasHorizontalWorkScroll(text, getStyle), false);
});

test('swipes over text inside an overflowing Work viewport are reserved at either RTL edge', () => {
    for (const scrollLeft of [0, -150, -300, 300]) {
        const { text } = surface({ scrollLeft });
        assert.equal(hasHorizontalWorkScroll(text, getStyle), true);
    }
});

test('a Work viewport without horizontal scrolling still allows tab swipes', () => {
    for (const width of [500, 600, 601]) {
        assert.equal(hasHorizontalWorkScroll(surface({ width }).text, getStyle), false);
    }
});

test('clipped continuous editor content does not count as a horizontal scrollbar', () => {
    for (const overflowX of ['hidden', 'clip', 'visible']) {
        assert.equal(hasHorizontalWorkScroll(surface({ overflowX }).text, getStyle), false);
    }
});

test('scrolling elsewhere in Work or in another tab does not lock the pointed area', () => {
    const { text, root } = surface();
    text.parentElement = root;
    assert.equal(hasHorizontalWorkScroll(text, getStyle), false);
    assert.equal(hasHorizontalWorkScroll(surface({ work: false }).text, getStyle), false);
    root.parentElement = { scrollWidth: 2000, clientWidth: 600, overflowX: 'auto' };
    assert.equal(hasHorizontalWorkScroll(text, getStyle), false);
    assert.equal(hasHorizontalWorkScroll(null, getStyle), false);
});
