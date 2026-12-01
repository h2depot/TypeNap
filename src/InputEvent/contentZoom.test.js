import assert from 'node:assert/strict';
import test from 'node:test';
import { handleContentPinch, handleContentWheel, isContentZoomed, nextContentZoom } from './contentZoom.js';

test('pinches scale smoothly in both directions and stop at 100–300%', () => {
    const smaller = nextContentZoom(2, { deltaY: 20, deltaMode: 0 });
    assert.ok(smaller < 2);
    assert.ok(Math.abs(nextContentZoom(smaller, { deltaY: -20, deltaMode: 0 }) - 2) < 1e-10);
    assert.equal(nextContentZoom(1, { deltaY: 10000 }), 1);
    assert.equal(nextContentZoom(1, { deltaY: -10000 }), 3);
    assert.equal(nextContentZoom(2, { deltaY: 1, deltaMode: 1 }),
        nextContentZoom(2, { deltaY: 16, deltaMode: 0 }));
});

test('two-finger scrolling pans both axes only above 100%, consumes edge gestures, and resets at 100%', () => {
    const previousDocument = globalThis.document;
    let overlay = false;
    globalThis.document = { querySelector: () => overlay };
    try {
        const properties = new Map();
        let graph = false;
        const surface = {
            querySelector: () => graph,
            parentElement: { getBoundingClientRect: () => ({ left: 100, top: 50, width: 800, height: 600 }) },
            style: { getPropertyValue: key => properties.get(key), setProperty: (key, value) => properties.set(key, value) },
        };
        const target = { closest: selector => selector === '[data-content-zoom]' ? surface : null };
        const wheel = (options = {}) => {
            const event = { target, ctrlKey: false, deltaX: 80, deltaY: 60, clientX: 500, clientY: 350,
                prevented: false, stopped: false,
                preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...options };
            handleContentWheel(event);
            return event;
        };
        assert.equal(isContentZoomed(target), false);
        assert.equal(wheel().prevented, false, '100% retains native scrolling and tab swipes');
        properties.set('--content-zoom', 2);
        assert.equal(isContentZoomed(target), true);
        const moved = wheel();
        assert.equal(moved.prevented, true);
        assert.equal(moved.stopped, true, 'the gesture cannot reach tab switching or nested scrollers');
        assert.equal(properties.get('--content-zoom-x'), '-80px');
        assert.equal(properties.get('--content-zoom-y'), '-60px');
        assert.equal(wheel({ deltaX: 10000, deltaY: 10000 }).stopped, true);
        assert.equal(properties.get('--content-zoom-x'), '-800px');
        assert.equal(properties.get('--content-zoom-y'), '-600px');
        assert.equal(wheel().stopped, true, 'edges do not release the swipe to tab switching');
        wheel({ deltaX: -10000, deltaY: -10000 });
        assert.equal(properties.get('--content-zoom-x'), '0px');
        assert.equal(properties.get('--content-zoom-y'), '0px');
        wheel({ deltaMode: 1, deltaX: 2, deltaY: 3 });
        assert.equal(properties.get('--content-zoom-x'), '-32px');
        assert.equal(properties.get('--content-zoom-y'), '-48px');
        overlay = true;
        assert.equal(wheel().prevented, false);
        overlay = false;
        graph = true;
        assert.equal(isContentZoomed(target), false);
        assert.equal(wheel().prevented, false, 'GraphMap keeps its own pan');
        graph = false;
        wheel({ ctrlKey: true, deltaY: 10000 });
        assert.equal(properties.get('--content-zoom'), 1);
        assert.equal(properties.get('--content-zoom-x'), '0px');
        assert.equal(properties.get('--content-zoom-y'), '0px');
        assert.equal(wheel().prevented, false, 'tab swipes resume at 100%');
    } finally {
        globalThis.document = previousDocument;
    }
});

test('only content receives the scale; shell and overlays suppress WebView zoom; GraphMap keeps its handler', () => {
    const previousDocument = globalThis.document;
    let overlay = false;
    globalThis.document = { querySelector: () => overlay };
    try {
        const properties = new Map();
        let graphVisible = false;
        const surface = {
            parentElement: { getBoundingClientRect: () => ({ left: 100, top: 50, width: 800, height: 600 }) },
            querySelector: () => graphVisible,
            style: { getPropertyValue: key => properties.get(key), setProperty: (key, value) => { properties.set(key, value); } },
        };
        const wheel = ({ content = true, graph = false, ctrlKey = true } = {}) => {
            const event = { ctrlKey, deltaY: -20, deltaX: 50, clientX: 500, clientY: 250, prevented: false, stopped: false,
                target: { closest: selector => selector === '[data-content-zoom]' ? (content ? surface : null) : graph },
                preventDefault() { this.prevented = true; },
                stopPropagation() { this.stopped = true; },
            };
            handleContentPinch(event);
            return event;
        };
        assert.equal(wheel({ ctrlKey: false }).prevented, false);
        assert.equal(properties.size, 0);
        assert.equal(wheel().stopped, true);
        const savedScale = properties.get('--content-zoom');
        assert.ok(savedScale > 1);
        // The same page point remains under the pointer after scaling.
        assert.ok(Math.abs(parseFloat(properties.get('--content-zoom-x')) + 400 * savedScale - 400) < 1e-10);
        assert.ok(Math.abs(parseFloat(properties.get('--content-zoom-y')) + 200 * savedScale - 200) < 1e-10);
        assert.equal(wheel({ content: false }).prevented, true);
        overlay = true;
        assert.equal(wheel().prevented, true);
        assert.equal(properties.get('--content-zoom'), savedScale);
        overlay = false;
        graphVisible = true;
        assert.equal(wheel({ graph: true }).prevented, false);
        assert.equal(properties.get('--content-zoom'), savedScale);
    } finally {
        globalThis.document = previousDocument;
    }
});
