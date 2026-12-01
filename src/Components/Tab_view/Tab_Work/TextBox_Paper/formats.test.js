import assert from 'node:assert/strict';
import test from 'node:test';
import { PAPER_FORMATS, getPaperFormat, getPaperDimensions, getPaperPreviewScale } from './formats.js';

test('A4 preview scales the complete 96-dpi sheet, including 16px text and 12px line numbers', () => {
    const format = getPaperFormat('a4');
    const scale = getPaperPreviewScale(format, 396, 280);
    assert.ok(Math.abs(scale - 280 / (297 * 96 / 25.4)) < 1e-10);
    assert.ok(Math.abs(16 * scale - 4) < .02);
    assert.ok(Math.abs(12 * scale - 3) < .02);
});

test('all paper previews fit the available area while preserving sheet proportions', () => {
    for (const format of PAPER_FORMATS) {
        const { width, height } = getPaperDimensions(format);
        for (const availableWidth of [100, 198, 396]) {
            const scale = getPaperPreviewScale(format, availableWidth, 280);
            assert.ok(width * scale <= availableWidth + 1e-8);
            assert.ok(height * scale <= 280 + 1e-8);
            assert.ok(Math.abs(width / height - format.widthMm / format.heightMm) < 1e-8);
        }
    }
});

test('uniform preview scaling preserves the number of writing rows and columns', () => {
    for (const format of PAPER_FORMATS) {
        const { width, height } = getPaperDimensions(format);
        const scale = getPaperPreviewScale(format, 396, 280);
        for (const fontSize of [12, 16, 24]) {
            for (const extent of [height - 127 - 48, width - 119 - 48]) {
                assert.equal(Math.floor((extent * scale) / (fontSize * 1.8 * scale)),
                    Math.floor(extent / (fontSize * 1.8)));
            }
        }
    }
});
