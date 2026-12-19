import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import previewStyles from './Preview.module.css';
import styles from '../../../SettingsView.module.css';
import textBoxStyles from '../../../../../Tab_view/Tab_Work/writingEditor.module.css';
import TN_IconButton from '../../../../../TNDesignSystem/TN_IconButton';
import TN_Tooltip from '../../../../../TNDesignSystem/TN_Tooltip';
import { DownArrow, LeftArrow } from '../../../../../../assets/IconList';
import LineNumbers from '../../../../../Tab_view/Tab_Work/Shared/LineNumbers';

export default function TextBoxPreview({ fontSize, writingFont, showLineCount = false }) {
    const { t } = useTranslation();
    const [previewText, setPreviewText] = useState(() => t("settings.design.sample"));
    const [previewTitle, setPreviewTitle] = useState('');
    const [editingTitle, setEditingTitle] = useState(false);
    const [isVertical, setIsVertical] = useState(false);
    const inputRef = useRef(null);
    const modeLabel = t(isVertical ? 'editor.writingMode.horizontal' : 'editor.writingMode.vertical');

    return (
        <div className={previewStyles.preview}>
            <div className={previewStyles.header}>
                <span className={styles.previewCaption}>{t("settings.design.preview")}</span>
                <div className={previewStyles.modeControl}>
                    <div className={previewStyles.modeButton}>
                        <TN_Tooltip content={modeLabel} position="left">
                            <TN_IconButton icon={isVertical ? <LeftArrow /> : <DownArrow />}
                                aria-label={modeLabel} aria-pressed={isVertical}
                                onClick={() => setIsVertical((value) => !value)} variant="secondary" size="small" />
                        </TN_Tooltip>
                    </div>
                </div>
            </div>
            <div className={previewStyles.viewport} data-textbox-preview>
                <div className={`${textBoxStyles.contentWrapper} ${isVertical ? textBoxStyles.vertical : textBoxStyles.horizontal} ${previewStyles.editor}`}>
                    <div className={textBoxStyles.editorContainer}>
                        <input
                            type="text"
                            className={`${textBoxStyles.titlebox} ${editingTitle ? textBoxStyles.edible : textBoxStyles.clickable}`}
                            aria-label={`${t("editor.titlePlaceholder")} ${t("settings.design.preview")}`}
                            placeholder={t("editor.titlePlaceholder")}
                            value={previewTitle}
                            onChange={(event) => setPreviewTitle(event.target.value)}
                            onFocus={() => setEditingTitle(true)}
                            onBlur={() => setEditingTitle(false)}
                        />
                        <div className={textBoxStyles.divider} />
                        <div className={textBoxStyles.editorShell}>
                            <textarea
                                ref={inputRef}
                                className={`${textBoxStyles.textbox} ${previewStyles.input}`}
                                data-line-count={showLineCount}
                                data-vertical={isVertical}
                                style={{ fontSize: `${fontSize ?? 16}px` }}
                                aria-label={`${t("settings.specialEditor.title")} ${t("settings.design.preview")}`}
                                placeholder={t("editor.bodyPlaceholder")}
                                value={previewText}
                                onChange={(event) => setPreviewText(event.target.value)}
                                spellCheck={false}
                            />
                            {showLineCount && <LineNumbers inputRef={inputRef} text={previewText}
                                isVertical={isVertical} fontSize={fontSize} writingFont={writingFont} />}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
