import { useState } from 'react';
import FishTailMark from '../../../../../Tab_view/Tab_Work/Shared/FishTailMark';
import { useTranslation } from 'react-i18next';
import styles from './Preview.module.css';
import { getManuscriptPaperLayout } from './layout';
import { getTitleViewport } from './titleViewport';

function FishTail() {
    return (
        <div className={styles.fishTail} aria-hidden="true">
            <FishTailMark className={styles.upperTail} />
            <span className={styles.lowerTail} />
        </div>
    );
}

function Grid({ pageSize, showFishTail, titlePosition, title, onTitleChange }) {
    const columns = pageSize / 20;
    const halfColumns = columns / 2;
    const capacity = halfColumns * 20;
    const halfUnits = halfColumns + (halfColumns - 1) * .4;
    const gridUnits = halfUnits * 2 + (showFishTail ? 2 : .4);
    const { t } = useTranslation();
    const [pages, setPages] = useState(['', '']);
    const [selections, setSelections] = useState([null, null]);
    const [titleSelection, setTitleSelection] = useState(null);
    const [titleWindowStart, setTitleWindowStart] = useState(0);
    const updateTitleSelection = (input) => {
        const cursor = input.selectionDirection === 'backward' ? input.selectionStart : input.selectionEnd;
        const value = input.value.replace(/[\r\n]/g, '');
        setTitleSelection({ start: input.selectionStart, end: input.selectionEnd });
        setTitleWindowStart((previous) => getTitleViewport(value, cursor, previous).start);
    };

    const updateSelection = (index, input) => {
        const selection = { start: input.selectionStart, end: input.selectionEnd };
        setSelections((current) => current.map((value, i) => i === index ? selection : value));
    };

    const renderHalf = (index) => {
        const hasTitle = index === 0 && titlePosition === 'inside';
        const bodyStart = hasTitle ? 20 : 0;
        const cells = Array.from({ length: capacity }, () => ({ character: '', start: pages[index].length }));
        const positions = [bodyStart];
        let position = bodyStart;
        let offset = 0;
        for (const character of pages[index]) {
            if (character === '\n') {
                position = (Math.floor(position / 20) + 1) * 20;
            } else {
                if (position < cells.length) cells[position] = { character, start: offset };
                position += 1;
            }
            offset += character.length;
            positions[offset] = position;
        }
        const selection = selections[index];
        const caret = selection && selection.start === selection.end ? positions[selection.start] : -1;
        if (!pages[index]) {
            for (const [offset, character] of Array.from(t('settings.specialEditor.previewBodyHint')).entries()) {
                if (bodyStart + offset >= capacity) break;
                cells[bodyStart + offset] = { character, start: 0, isPlaceholder: true };
            }
        }
        const titleCharacters = Array.from(title || t('settings.specialEditor.previewTitleHint'));
        const titleViewport = getTitleViewport(title,
            titleSelection?.start ?? titleCharacters.slice(0, titleWindowStart).join('').length, titleWindowStart);
        // Keep the last viewed portion visible when the title loses focus.
        const visibleTitle = title ? titleViewport.visible.map((entry) => entry.character) : titleCharacters;
        if (hasTitle) {
            for (let row = 0; row < 20; row += 1) {
                const sourceOffset = titleCharacters.slice(0, titleViewport.start + Math.max(0, row - 2)).join('').length;
                cells[row] = { character: row >= 2 ? visibleTitle[row - 2] || '' : '', start: sourceOffset, isTitle: true, isPlaceholder: !title };
            }
        }
        const titleCaret = titleSelection && titleSelection.start === titleSelection.end
            ? 2 + titleViewport.cursorCell : -1;

        return (
            <div className={styles.half} data-side={index === 0 ? "right" : "left"}>
                <div className={styles.columns} aria-hidden="true">
                    {Array.from({ length: halfColumns }, (_, column) => (
                        <span className={styles.column} key={column} />
                    ))}
                </div>
                <div className={styles.characters} aria-hidden="true">
                    {cells.map(({ character, start, isTitle, isPlaceholder }, cell) => {
                        const activeCaret = isTitle ? titleCaret : caret;
                        const limit = isTitle ? 20 : capacity;
                        const activeSelection = isTitle ? titleSelection : selection;
                        const showCaret = activeCaret === cell || activeCaret === limit && cell === limit - 1;
                        return (
                        <span key={`${cell}-${showCaret ? activeSelection.start : 'idle'}`} className={styles.character}
                            data-caret={showCaret || undefined}
                            data-caret-end={activeCaret === limit && cell === limit - 1 || undefined}
                            data-placeholder={isPlaceholder || undefined}
                            data-selected={activeSelection && start >= activeSelection.start && start < activeSelection.end || undefined}>
                            <span className={styles.glyph}>{character}</span>
                        </span>
                        );
                    })}
                </div>
                <textarea
                    className={styles.input}
                    aria-label={`${t('settings.specialEditor.previewBodyHint')} ${index + 1}/2`}
                    placeholder={t('settings.specialEditor.previewBodyHint')}
                    value={pages[index]}
                    onChange={(event) => {
                        const value = event.currentTarget.value;
                        setPages((current) => current.map((text, i) => i === index ? value : text));
                        updateSelection(index, event.currentTarget);
                    }}
                    onSelect={(event) => updateSelection(index, event.currentTarget)}
                    onFocus={(event) => updateSelection(index, event.currentTarget)}
                    onBlur={() => setSelections((current) => current.map((value, i) => i === index ? null : value))}
                    onClick={(event) => {
                        const input = event.currentTarget;
                        if (input.selectionStart !== input.selectionEnd || event.shiftKey) return;
                        const bounds = input.getBoundingClientRect();
                        const row = Math.max(0, Math.min(19, Math.floor((event.clientY - bounds.top) / (bounds.height / 20))));
                        const column = Math.max(0, Math.min(halfColumns - 1, Math.floor((bounds.right - event.clientX) / (bounds.width / halfUnits * 1.4))));
                        const target = Math.max(0, cells[column * 20 + row].start);
                        input.setSelectionRange(target, target);
                        updateSelection(index, input);
                    }}
                    maxLength={capacity - bodyStart}
                    spellCheck={false}
                    wrap="soft"
                />
                {hasTitle && <textarea
                    className={`${styles.input} ${styles.titleInput}`}
                    aria-label={t('editor.titlePlaceholder')}
                    value={title}
                    placeholder={t('settings.specialEditor.previewTitleHint')}
                    wrap="off"
                    onChange={(event) => {
                        onTitleChange(event.currentTarget.value.replace(/[\r\n]/g, ''));
                        updateTitleSelection(event.currentTarget);
                    }}
                    onFocus={(event) => updateTitleSelection(event.currentTarget)}
                    onSelect={(event) => updateTitleSelection(event.currentTarget)}
                    onBlur={() => setTitleSelection(null)}
                    onClick={(event) => {
                        const input = event.currentTarget;
                        if (input.selectionStart !== input.selectionEnd || event.shiftKey) return;
                        const bounds = input.getBoundingClientRect();
                        const row = Math.floor((event.clientY - bounds.top) / (bounds.height / 20));
                        const target = titleCharacters.slice(0, titleViewport.start + Math.max(0, row - 2)).join('').length;
                        input.setSelectionRange(Math.min(title.length, target), Math.min(title.length, target));
                        updateTitleSelection(input);
                    }}
                    spellCheck={false}
                />}
            </div>
        );
    };

    return (
        <div className={styles.grid} data-fish-tail={showFishTail}
            style={{ '--half-columns': halfColumns, '--grid-units': gridUnits }}>
            {renderHalf(1)}
            {showFishTail && <FishTail />}
            {renderHalf(0)}
            {titlePosition === 'outside' && <textarea
                className={styles.outsideTitle}
                aria-label={t('editor.titlePlaceholder')}
                placeholder={t('settings.specialEditor.previewTitleHint')}
                value={title}
                wrap="off"
                title={title || t('settings.specialEditor.previewTitleHint')}
                onChange={(event) => {
                    const value = event.currentTarget.value.replace(/[\r\n]/g, '');
                    const cursor = event.currentTarget.selectionEnd;
                    onTitleChange(value);
                    setTitleWindowStart((previous) => getTitleViewport(value, cursor, previous).start);
                }}
                spellCheck={false}
            />}
            <span className={styles.count} aria-hidden="true">20 {'\u00d7'} {columns}</span>
        </div>
    );
}

export default function ManuscriptPreview({ pageSize = 400, showFishTail = true, titlePosition = 'outside' }) {
    const { t } = useTranslation();
    const [title, setTitle] = useState('');
    const { width, height } = getManuscriptPaperLayout(pageSize, showFishTail);

    return (
        <div className={styles.preview}>
            <span className={styles.caption}>{t('settings.design.preview')}</span>
            <p className={styles.editHint}>{t('settings.specialEditor.previewEditHint')}</p>
            <div className={styles.paperArea} data-manuscript-preview data-title-position={titlePosition}>
                <div className={styles.paperViewport}>
                    <div className={styles.paper} style={{ '--paper-width': `${width}px`, '--paper-ratio': `${width} / ${height}` }}>
                        <Grid key={pageSize} pageSize={pageSize} showFishTail={showFishTail}
                            titlePosition={titlePosition} title={title} onTitleChange={setTitle} />
                    </div>
                </div>
            </div>
        </div>
    );
}
