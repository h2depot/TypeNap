import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Entity, Map as MapIcon, User } from '../../../../../assets/IconList';
import CharacterPhoto from '../../../../../assets/CharacterPhoto';
import EntityPhoto from '../../../../../assets/EntityPhoto';
import WorldPhoto from '../../../../../assets/WorldPhoto';
import { TemplateSection } from '../../../../Templates/TemplateStackEditor';
import base from '../../../../Tab_view/Tab_Work/writingEditor.module.css';
import json from '../../../../JSONBox/jsonbox.module.css';
import settings from '../../SettingsView.module.css';
import styles from './StructureEditorPreview.module.css';
import { useAppSettings } from '../../../../../store/saving/appSettings';
import { getPaperColor } from '../../../../../Constants/paperColors';
import { getPaperFormat, getPaperDimensions } from '../../../../Tab_view/Tab_Work/TextBox_Paper/formats';
import ContentTypeFilter from '../../../../ContentTypeFilter';

const types = {
    character: { Icon: User, Photo: CharacterPhoto, ratio: 311 / 489 },
    entity: { Icon: Entity, Photo: EntityPhoto, ratio: 411 / 472 },
    world: { Icon: MapIcon, Photo: WorldPhoto, ratio: 499 / 388 },
};

// Local sample data only: preview edits never reach workspace or template stores.
function makeSample(t, contentType) {
    const sample = t(`settings.structureEditor.samples.${contentType}`, { returnObjects: true });
    return {
        title: sample.title,
        summary: sample.summary,
        entry: {
            definition: {
                id: 'structure-preview', name: t('settings.structureEditor.sampleSection'), scope: 'private', revision: 1,
                fields: sample.fields.map((field, index) => ({ id: `preview-${index}`, label: field.label, type: Array.isArray(field.value) ? 'StringList' : 'String', options: [] })),
            },
            values: Object.fromEntries(sample.fields.map((field, index) => [`preview-${index}`, field.value])),
        },
    };
}

export default function StructureEditorPreview({ contentType, onContentTypeChange }) {
    const { t, i18n } = useTranslation();
    // Reset only the sample, keeping the switch mounted so keyboard focus stays put.
    return <div className={styles.preview}>
        <div className={styles.header}>
            <span className={settings.previewCaption}>{t('settings.design.preview')}</span>
            <ContentTypeFilter value={contentType} onChange={onContentTypeChange}
                types={['character', 'world', 'entity']} showAll={false}
                aria-label={t('settings.structureEditor.previewTarget')} />
        </div>
        <Preview key={`${i18n.resolvedLanguage}/${contentType}`} contentType={contentType} t={t} />
    </div>;
}

function Preview({ contentType, t }) {
    const [sample, setSample] = useState(() => makeSample(t, contentType));
    const config = useAppSettings(state => state.settings);
    const paper = config.structureEditor === 'paper';
    const format = getPaperFormat(config.structurePaperFormat);
    const dimensions = getPaperDimensions(format);
    const fontSize = config.fontSize ?? 16;
    const viewportRef = useRef(null);
    const summaryRef = useRef(null);
    const [availableWidth, setAvailableWidth] = useState(340);
    // Match the writing paper preview at 80% width, preserving the paper ratio.
    const scale = paper ? availableWidth * 0.8 / dimensions.width : 0.5;
    const editorRef = useRef(null);
    const [previewHeight, setPreviewHeight] = useState(0);
    const { Icon, Photo, ratio } = types[contentType];
    const photoWidth = Math.sqrt(24000 * ratio);

    useLayoutEffect(() => {
        const viewport = viewportRef.current;
        const measure = () => setAvailableWidth(viewport.clientWidth);
        const observer = new ResizeObserver(measure);
        observer.observe(viewport);
        measure();
        return () => observer.disconnect();
    }, []);

    useLayoutEffect(() => {
        const summary = summaryRef.current;
        const resize = () => {
            summary.style.height = 'auto';
            summary.style.height = `${summary.scrollHeight}px`;
        };
        let width = summary.clientWidth;
        const observer = new ResizeObserver(() => {
            if (width !== summary.clientWidth) { width = summary.clientWidth; resize(); }
        });
        observer.observe(summary);
        resize();
        return () => observer.disconnect();
    }, [sample.summary, paper, fontSize]);

    useLayoutEffect(() => {
        const editor = editorRef.current;
        // Transforms don't reserve layout space. Track the document's natural
        // height so the preview fits edits without overlapping adjacent controls.
        const measure = () => setPreviewHeight(Math.ceil(editor.offsetHeight * scale));
        const observer = new ResizeObserver(measure);
        observer.observe(editor);
        measure();
        return () => observer.disconnect();
    }, [scale]);

    return <div ref={viewportRef} className={styles.viewport} style={{ height: previewHeight }}>
            <div ref={editorRef} className={`${base.contentWrapper} ${json.workspace} ${json.documentFrame} ${styles.editor} ${paper ? styles.paper : ''}`}
                style={{ transform: `scale(${scale})`, ...(paper ? { left: availableWidth * 0.1, width: dimensions.width, '--paper-height': `${dimensions.height}px`, '--paper-color': getPaperColor(config.structurePaperColor).color } : {}) }}
                data-locked="true" data-structure-preview>
                <article className={`${json.document} ${styles.document}`} style={{ '--preview-font-size': `${fontSize}px`, '--preview-line-height': `${fontSize * 1.8}px` }}>
                    <div className={`${json.overviewRow} ${styles.overview}`}>
                        <div className={json.overviewFields}>
                            <div className={json.titleRow}>
                                <Icon size={32} className={json.characterIcon} aria-hidden="true" />
                                <input className={json.title} aria-label={t('settings.structureEditor.sampleTitle')} value={sample.title}
                                    onChange={event => setSample({ ...sample, title: event.target.value })} />
                            </div>
                            <section className={json.summarySection}>
                                <div className={json['section-heading']}><h2>{t('settings.structureEditor.summary')}</h2></div>
                                <div className={styles.summaryShell}>
                                    <textarea ref={summaryRef} className={`${json.summary} ${styles.summary}`} aria-label={t('settings.structureEditor.sampleSummary')} value={sample.summary}
                                        onChange={event => setSample({ ...sample, summary: event.target.value })} />
                                </div>
                            </section>
                        </div>
                        <div className={json.photoRow} style={{ '--photo-width': `${photoWidth}px` }} inert aria-hidden="true">
                            <Photo name={sample.title} imagePaths={[]} width={photoWidth} height={photoWidth / ratio} />
                        </div>
                    </div>
                    <TemplateSection entry={sample.entry} menuItems={[]} deletionLocked
                        onChange={entry => setSample({ ...sample, entry })} />
                </article>
            </div>
    </div>;
}
