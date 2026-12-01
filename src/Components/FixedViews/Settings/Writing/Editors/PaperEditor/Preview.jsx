import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './Preview.module.css';
import { getPaperFormat } from './formats';
import { getPaperDimensions } from '../../../../../Tab_view/Tab_Work/TextBox_Paper/formats';
import TN_IconButton from '../../../../../TNDesignSystem/TN_IconButton';
import TN_Tooltip from '../../../../../TNDesignSystem/TN_Tooltip';
import { DownArrow, LeftArrow } from '../../../../../../assets/IconList';
import PaperLineNumbers from '../../../../../Tab_view/Tab_Work/Shared/PaperLineNumbers';
import { getPaperColor } from '../../../../../../Constants/paperColors';

export default function PaperPreview({ fontSize = 16, paperFormat = 'a4', paperColor = 'white', showUnderlines = false, showLineCount = false }) {
    const { t } = useTranslation();
    const [title, setTitle] = useState('');
    const [text, setText] = useState('');
    const [isVertical, setIsVertical] = useState(false);
    const modeLabel = t(isVertical ? 'editor.writingMode.horizontal' : 'editor.writingMode.vertical');
    const format = getPaperFormat(paperFormat);
    const { width, height } = getPaperDimensions(format);
    const areaRef = useRef(null);
    const [areaWidth, setAreaWidth] = useState(340);
    // Both paper previews use 80% of the available width, preserving the paper ratio.
    const scale = areaWidth * 0.8 / width;
    const bodyFontSize = fontSize;
    const bodyRef = useRef(null);
    const [bodySize, setBodySize] = useState({ width: 0, height: 0 });
    useLayoutEffect(() => {
        const area = areaRef.current;
        const measure = () => setAreaWidth(area.clientWidth);
        const observer = new ResizeObserver(measure);
        observer.observe(area);
        measure();
        return () => observer.disconnect();
    }, []);
    useLayoutEffect(() => {
        const element = bodyRef.current;
        const measure = () => setBodySize({ width: element.clientWidth, height: element.clientHeight });
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        measure();
        return () => observer.disconnect();
    }, []);

    return (
        <div className={styles.preview}>
            <div className={styles.header}>
                <span className={styles.caption}>{t('settings.design.preview')}</span>
                <div className={styles.modeControl}>
                    <div className={styles.modeButton}>
                        <TN_Tooltip content={modeLabel} position="left">
                            <TN_IconButton icon={isVertical ? <LeftArrow /> : <DownArrow />}
                                aria-label={modeLabel} aria-pressed={isVertical}
                                onClick={() => setIsVertical((value) => !value)} variant="secondary" size="small" />
                        </TN_Tooltip>
                    </div>
                </div>
            </div>
            <div className={styles.paperArea} ref={areaRef}>
                <div className={styles.paperViewport} style={{ width: width * scale, height: height * scale }}>
                <div className={styles.paper} data-paper-format={format.id} data-vertical={isVertical} style={{
                    width, height, transform: `scale(${scale})`, '--paper-color': getPaperColor(paperColor).color,
                }}>
                    <input className={styles.title}
                        aria-label={t('editor.titlePlaceholder')}
                        placeholder={t('settings.specialEditor.previewTitleHint')}
                        value={title} onChange={(event) => setTitle(event.currentTarget.value)} />
                    <div className={styles.bodyShell} ref={bodyRef} data-line-count={showLineCount}
                        style={{ '--body-line-height': `${bodyFontSize * 1.8}px`, '--number-gutter': '32px', '--number-gap': '12px' }}>
                    <textarea className={styles.body}
                        data-underlines={showUnderlines}
                        aria-label={t('settings.specialEditor.previewBodyHint')}
                        placeholder={t('settings.specialEditor.previewBodyHint')}
                        style={{ fontSize: `${bodyFontSize}px`, '--body-line-height': `${bodyFontSize * 1.8}px` }}
                        value={text} onChange={(event) => setText(event.currentTarget.value)}
                        spellCheck={false} />
                    {showLineCount && <PaperLineNumbers width={bodySize.width} height={bodySize.height}
                        lineHeight={bodyFontSize * 1.8} gutter={32} isVertical={isVertical} />}
                    </div>
                </div>
                </div>
            </div>
        </div>
    );
}
