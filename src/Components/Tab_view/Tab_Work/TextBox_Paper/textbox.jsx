import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { EditorContent } from '@tiptap/react';
import { getPaperFormat, getPaperDimensions } from './formats';
import { measurePaperLines, paperPaginationKey } from './pagination';
import { getPageFlow, normalizePageDirection } from '../Shared/pageFlow';
import styles from './textbox.module.css';
import useVisiblePage from '../Shared/useVisiblePage';
import PaperLineNumbers from '../Shared/PaperLineNumbers';
import { getPaperColor } from '../../../../Constants/paperColors';

export default function PaperEditor({ editor, titleInput, isVertical, fontSize, settings, onPageChange }) {
    const format = getPaperFormat(settings.paperFormat);
    const direction = normalizePageDirection(settings.paperPageDirection);
    const viewportRef = useRef(null);
    const horizontalRangeRef = useRef(null);
    const [viewportWidth, setViewportWidth] = useState(0);
    const [measured, setMeasured] = useState({ count: 1 });
    const { width, height } = getPaperDimensions(format);
    const lineHeight = fontSize * 1.8;
    const showLineCount = settings.paperLineCount ?? false;
    const gutterExtent = showLineCount ? 44 : 0;
    const baseBodyTop = isVertical ? 56 : 127;
    const bodyTop = baseBodyTop + (isVertical ? gutterExtent : 0);
    const bodyRight = isVertical ? 119 : 48;
    const bodyWidth = width - bodyRight - 48 - (isVertical ? 0 : gutterExtent);
    const bodyHeight = height - bodyTop - 48;
    const capacity = Math.max(1, Math.floor((isVertical ? bodyWidth : bodyHeight) / lineHeight));
    const pages = Math.max(1, Math.ceil(measured.count / capacity));
    const flow = getPageFlow({ width, height, pages, direction });
    useVisiblePage(viewportRef, pages, `${width}:${height}:${direction}:${viewportWidth}`, onPageChange);

    useLayoutEffect(() => {
        const viewport = viewportRef.current;
        const maximum = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
        const previous = horizontalRangeRef.current;
        // The viewport is LTR to keep its vertical scrollbar on the right.
        // Preserve the distance from the rightmost sheet as pages are added.
        if (direction === 'left') {
            viewport.scrollLeft = previous?.direction === direction
                ? viewport.scrollLeft + maximum - previous.maximum
                : maximum;
        }
        horizontalRangeRef.current = { maximum, direction };
    }, [flow.width, direction, viewportWidth]);

    useEffect(() => {
        const frame = requestAnimationFrame(() => {
            viewportRef.current.scrollTop = 0;
            const viewport = viewportRef.current;
            viewport.scrollLeft = direction === 'left' ? viewport.scrollWidth - viewport.clientWidth : 0;
        });
        return () => cancelAnimationFrame(frame);
    }, [direction, isVertical]);

    useLayoutEffect(() => {
        const element = viewportRef.current;
        const measure = () => setViewportWidth(element.clientWidth - 32);
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        measure();
        return () => observer.disconnect();
    }, []);

    useLayoutEffect(() => {
        if (!editor) return;
        let frame;
        let disposed = false;
        const measure = () => {
            if (disposed || editor.isDestroyed || editor.view.composing) return;
            const result = measurePaperLines(editor.state.doc, editor.view.dom,
                { bodyWidth, bodyHeight, lineHeight, isVertical });
            setMeasured(result);
            editor.view.dispatch(editor.state.tr.setMeta(paperPaginationKey, {
                ...result, width, height, lineHeight, capacity, direction, isVertical,
            }));
        };
        const schedule = () => {
            if (disposed) return;
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(measure);
        };
        editor.on('update', schedule);
        const dom = editor.view.dom;
        dom.addEventListener('compositionend', schedule);
        measure();
        document.fonts?.ready.then(schedule);
        document.fonts?.addEventListener('loadingdone', schedule);
        return () => {
            disposed = true;
            cancelAnimationFrame(frame);
            editor.off('update', schedule);
            dom.removeEventListener('compositionend', schedule);
            document.fonts?.removeEventListener('loadingdone', schedule);
            if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(paperPaginationKey, null));
        };
    }, [editor, width, height, bodyWidth, bodyHeight, lineHeight, capacity, direction, isVertical, settings.writingFont]);

    return (
        <div className={styles.viewport} ref={viewportRef}>
            <div className={styles.track} style={{ paddingInline: Math.max(0, (viewportWidth - width) / 2) }}>
                <div className={styles.paper} data-paper-format={format.id} data-vertical={isVertical}
                    data-page-direction={direction} style={{ width: flow.width, height: flow.height,
                        '--paper-width': `${width}px`, '--paper-height': `${height}px`,
                        '--paper-color': getPaperColor(settings.paperColor).color,
                        '--body-font-size': `${fontSize}px`, '--body-line-height': `${lineHeight}px`,
                        '--body-top': `${bodyTop}px`, '--body-right': `${bodyRight}px`,
                        '--number-top': `${baseBodyTop}px`,
                        '--number-width': `${width - bodyRight - 48}px`, '--number-height': `${height - baseBodyTop - 48}px`,
                        '--body-width': `${bodyWidth}px`, '--body-height': `${bodyHeight}px`,
                        '--continuous-width': `${isVertical ? measured.count * lineHeight : bodyWidth}px`,
                        '--continuous-height': `${isVertical ? bodyHeight : measured.count * lineHeight}px` }}>
                    <div className={styles.sheets} aria-hidden="true">
                        {Array.from({ length: pages }, (_, page) => <div className={styles.sheet} key={page} data-writing-page={page + 1}
                            style={flow.pagePosition(page)}>
                            {settings.paperUnderlines && <div className={styles.rules} />}
                            {showLineCount && <div className={styles.numberArea}>
                                <PaperLineNumbers width={bodyWidth} height={bodyHeight}
                                    lineHeight={lineHeight} isVertical={isVertical} />
                            </div>}
                            <span className={styles.count}>{page + 1} / {pages}</span>
                        </div>)}
                    </div>
                    {titleInput}
                    <EditorContent editor={editor} className={styles.body} />
                </div>
            </div>
        </div>
    );
}
