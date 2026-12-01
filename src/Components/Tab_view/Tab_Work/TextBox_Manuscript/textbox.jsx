import { EditorContent } from '@tiptap/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { fitManuscriptCell, getManuscriptLayout } from './layout';
import styles from './textbox.module.css';
import FishTailMark from '../Shared/FishTailMark';
import useVisiblePage from '../Shared/useVisiblePage';

export default function ManuscriptEditor({ editor, titleInput, fontSize, settings, onPageChange }) {
    const viewportRef = useRef(null);
    const [viewport, setViewport] = useState({ width: 0, height: 0 });
    useEffect(() => {
        const frame = requestAnimationFrame(() => {
            viewportRef.current.scrollTop = 0;
            viewportRef.current.scrollLeft = 0;
        });
        return () => cancelAnimationFrame(frame);
    }, [settings.manuscriptPageDirection]);
    useLayoutEffect(() => {
        const element = viewportRef.current;
        const measure = () => {
            const style = getComputedStyle(element);
            const width = element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            const height = element.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
            setViewport((previous) => previous.width === width && previous.height === height ? previous : { width, height });
        };
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        measure();
        return () => observer.disconnect();
    }, []);
    const layout = editor ? getManuscriptLayout(editor.state.doc, settings) : null;
    const cell = layout ? fitManuscriptCell(layout, fontSize, viewport.width, viewport.height) : 0;
    const down = settings.manuscriptPageDirection === 'down';
    useVisiblePage(viewportRef, layout?.pages ?? 1, `${cell}:${down}:${layout?.paperWidthUnits}:${layout?.paperHeightUnits}`, onPageChange);
    if (!editor) return <div className={styles.viewport} ref={viewportRef} />;
    const heightUnits = down ? layout.paperHeightUnits + (layout.pages - 1) * (layout.paperHeightUnits + 2.8) : layout.paperHeightUnits;
    const half = <div className={styles.half}>{Array.from({ length: layout.columns / 2 }, (_, i) => <span key={i} />)}</div>;
    return (
        <div className={styles.viewport} ref={viewportRef}>
            <div className={styles.pageTrack} style={{
                '--page-inset': `${Math.max(0, (viewport.width - layout.paperWidthUnits * cell) / 2)}px`,
            }}>
            <div className={styles.manuscript} data-title-position={layout.insideTitle ? 'inside' : 'outside'} data-page-direction={down ? 'down' : 'left'}
                style={{ '--cell': `${cell}px`, '--columns': layout.columns,
                    '--grid-units': layout.gridUnits,
                    '--paper-width': `${layout.paperWidthUnits * cell}px`,
                    '--paper-height': `${layout.paperHeightUnits * cell}px`,
                    '--margin-x': `${layout.marginX * cell}px`, '--margin-y': `${layout.marginY * cell}px`,
                    '--body-width': `${layout.bodyWidthUnits * cell}px`,
                    '--page-body-width': `${layout.pageUnits * cell}px`,
                    width: `${(down ? layout.paperWidthUnits : layout.widthUnits) * cell}px`, height: `${heightUnits * cell}px` }}>
                <div className={styles.sheets} aria-hidden="true">
                    {Array.from({ length: layout.pages }, (_, index) => (
                        <div className={styles.sheet} key={index} data-writing-page={index + 1}
                            style={{ right: down ? 0 : `${index * layout.stepUnits * cell}px`, top: down ? `${index * (layout.paperHeightUnits + 2.8) * cell}px` : 0 }}>
                            <div className={styles.grid} data-fish-tail={layout.fishTail}>
                                {half}
                                {layout.fishTail && <div className={styles.fishTail}><FishTailMark className={styles.upperTail} /><span className={styles.lowerTail} /></div>}
                                {half}
                            </div>
                            <span className={styles.count}>{index + 1} / {layout.pages} · 20 × {layout.columns}</span>
                        </div>
                    ))}
                </div>
                {layout.insideTitle ? titleInput : <textarea
                    {...titleInput.props}
                    type={undefined}
                    className={styles.outsideTitle}
                    wrap="off"
                    spellCheck={false}
                    title={titleInput.props.value || titleInput.props.placeholder}
                    onFocus={titleInput.props.onClick}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                            event.preventDefault();
                        }
                        titleInput.props.onKeyDown?.(event);
                    }}
                    onChange={(event) => {
                        event.currentTarget.value = event.currentTarget.value.replace(/[\r\n]/g, '');
                        titleInput.props.onChange?.(event);
                    }}
                />}
                <EditorContent editor={editor} className={styles.body} />
            </div>
            </div>
        </div>
    );
}
