import { useLayoutEffect, useState } from 'react';
import styles from './LineNumbers.module.css';

export default function LineNumbers({ inputRef, text, isVertical, fontSize, writingFont }) {
    const [layout, setLayout] = useState({ lines: [], lineHeight: 0 });
    const [scroll, setScroll] = useState({ top: 0, left: 0 });

    useLayoutEffect(() => {
        const input = inputRef.current;
        if (!input) return;
        let disposed = false;

        const measure = () => {
            if (disposed) return;
            const computed = getComputedStyle(input);
            // Measure the actual paragraphs for contenteditable, including wrapped lines.
            if (input.isContentEditable) {
                const bounds = input.getBoundingClientRect();
                const lineHeight = parseFloat(computed.lineHeight) || parseFloat(computed.fontSize) * 1.8;
                const lines = Array.from(input.children).map((paragraph) => {
                    const rect = paragraph.getBoundingClientRect();
                    return { top: rect.top - bounds.top + input.scrollTop,
                        left: rect.right - bounds.left + input.scrollLeft - lineHeight };
                });
                setLayout({ lines, lineHeight });
                setScroll({ top: input.scrollTop, left: input.scrollLeft });
                return;
            }
            const mirror = document.createElement('div');
            for (const property of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight',
                'letterSpacing', 'tabSize', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
                'whiteSpace', 'wordBreak', 'overflowWrap', 'writingMode', 'textOrientation', 'direction']) {
                mirror.style[property] = computed[property];
            }
            Object.assign(mirror.style, {
                position: 'fixed', left: '-100000px', top: '0', visibility: 'hidden',
                pointerEvents: 'none', boxSizing: 'border-box', border: '0',
                width: `${input.clientWidth}px`, height: `${input.clientHeight}px`,
            });
            const paragraphs = text.replace(/\r\n?/g, '\n').split('\n').map((line) => {
                const paragraph = document.createElement('div');
                paragraph.textContent = line || '\u200b';
                mirror.appendChild(paragraph);
                return paragraph;
            });
            document.body.appendChild(mirror);
            try {
                const bounds = mirror.getBoundingClientRect();
                const lineHeight = parseFloat(computed.lineHeight) || parseFloat(computed.fontSize) * 1.8;
                const lines = paragraphs.map((paragraph) => {
                    const rect = paragraph.getBoundingClientRect();
                    return { top: rect.top - bounds.top, left: rect.right - bounds.left - lineHeight };
                });
                setLayout({ lines, lineHeight });
                setScroll({ top: input.scrollTop, left: input.scrollLeft });
            } finally {
                mirror.remove();
            }
        };

        const syncScroll = () => setScroll({ top: input.scrollTop, left: input.scrollLeft });
        const observer = new ResizeObserver(measure);
        observer.observe(input);
        input.addEventListener('scroll', syncScroll, { passive: true });
        measure();
        document.fonts?.ready.then(measure);
        return () => {
            disposed = true;
            observer.disconnect();
            input.removeEventListener('scroll', syncScroll);
        };
    }, [inputRef, text, isVertical, fontSize, writingFont]);

    return (
        <div className={styles.lineNumbers} data-vertical={isVertical} aria-hidden="true">
            {layout.lines.map((line, index) => (
                <span key={index} className={styles.lineNumber} style={isVertical
                    ? { left: line.left - scroll.left, top: 8, width: layout.lineHeight, height: 20 }
                    : { left: 12, top: line.top - scroll.top, width: 24, height: layout.lineHeight }}>
                    {index + 1}
                </span>
            ))}
        </div>
    );
}
