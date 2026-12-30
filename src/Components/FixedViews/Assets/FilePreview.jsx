import { lazy, Suspense, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useTranslation } from 'react-i18next';
import { PenNib, Trash2 } from '../../../assets/IconList';
import { TN_Button, TN_IconButton } from '../../TNDesignSystem';
import { GalleryDialog } from '../Image/ImageDialogs';
import galleryStyles from '../Image/ImageView.module.css';
import { fileExtension, getAssetPreview } from './assetFileTypes';
import { getFileExtensionInfo } from './fileExtensionInfo';
import styles from './AssetsManager.module.css';

const PdfPreview = lazy(() => import('./PdfPreview'));
const TEXT_LIMIT = 256 * 1024;

function readText(buffer) {
    const truncated = buffer.byteLength > TEXT_LIMIT;
    const input = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, TEXT_LIMIT));
    const options = { stream: truncated };
    if (input[0] === 0xff && input[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(input, options), truncated };
    if (input[0] === 0xfe && input[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(input, options), truncated };
    try {
        return { text: new TextDecoder('utf-8', { fatal: true }).decode(input, options), truncated };
    } catch {
        return { text: new TextDecoder('shift_jis').decode(input, options), truncated };
    }
}

export default function FilePreview({ file, size, busy, inactive, openError, onClose, onOpen, onRename, onDelete }) {
    const { t, i18n } = useTranslation();
    const { kind, mime } = getAssetPreview(fileExtension(file.name));
    const extensionInfo = getFileExtensionInfo(file.name, i18n.resolvedLanguage || i18n.language);
    const [showExtensionInfo, setShowExtensionInfo] = useState(false);
    const [content, setContent] = useState(null);
    const [error, setError] = useState('');

    useEffect(() => {
        if (kind === 'unsupported') return;
        let active = true;
        let objectUrl;
        const load = async () => {
            try {
                const buffer = await invoke('read_asset_preview', { name: file.name });
                if (!active) return;
                if (kind === 'docx') {
                    const { default: mammoth } = await import('mammoth');
                    if (!active) return;
                    const result = await mammoth.extractRawText({ arrayBuffer: buffer });
                    if (active) setContent({ text: result.value.slice(0, TEXT_LIMIT), truncated: result.value.length > TEXT_LIMIT });
                } else if (kind === 'text') {
                    setContent(readText(buffer));
                } else if (kind === 'image') {
                    objectUrl = URL.createObjectURL(new Blob([buffer], { type: mime }));
                    setContent({ url: objectUrl });
                } else {
                    setContent({ buffer });
                }
            } catch (failure) {
                if (active) setError(failure === 'asset-preview-too-large' ? 'previewTooLarge' : 'previewFailed');
            }
        };
        void load();
        return () => {
            active = false;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [file.name, kind, mime]);

    const loading = <p role="status">{t('common.loading')}</p>;
    let preview = loading;
    if (kind === 'unsupported') preview = <p role="status">{t('assetsManager.previewUnavailable')}</p>;
    else if (error) preview = <p role="alert">{t(`assetsManager.${error}`)}</p>;
    else if (content?.url) preview = <img src={content.url} alt={file.name} onError={() => setError('previewFailed')} />;
    else if (content?.buffer) preview = <Suspense fallback={loading}><PdfPreview buffer={content.buffer} name={file.name} /></Suspense>;
    else if (content) preview = <div className={styles.textPreview}>
        {content.truncated && <p role="status">{t('assetsManager.previewTruncated')}</p>}
        {content.text.trim() ? <pre tabIndex={0} aria-label={file.name}>{content.text}</pre>
            : <p>{t('assetsManager.previewEmpty')}</p>}
    </div>;

    return <><GalleryDialog title={t('assetsManager.preview')} maxWidth="1000px" inactive={inactive || showExtensionInfo} onClose={onClose}>
        <div className={galleryStyles.previewContent}>
            <div className={galleryStyles.preview}>{preview}</div>
            <div className={galleryStyles.previewHeading}>
                <p className={galleryStyles.previewName} title={file.name}>{file.name}</p>
                <div className={galleryStyles.previewActions}>
                    <TN_Button size="small" variant="secondary" disabled={busy}
                        aria-label={t('assetsManager.openNamed', { name: file.name })} onClick={onOpen}>{t('assetsManager.open')}</TN_Button>
                    <TN_IconButton size="small" disabled={busy} icon={<PenNib size={18} />}
                        title={t('common.rename')} aria-label={t('assetsManager.renameNamed', { name: file.name })} onClick={onRename} />
                    <TN_IconButton size="small" disabled={busy} icon={<Trash2 size={18} />}
                        title={t('common.delete')} aria-label={t('assetsManager.deleteNamed', { name: file.name })} onClick={onDelete} />
                </div>
            </div>
            <span className={styles.fileSize}>{size}</span>
            <div>
                <TN_Button size="small" variant="secondary" disabled={busy} aria-haspopup="dialog"
                    onClick={() => setShowExtensionInfo(true)}>
                    {t(extensionInfo.extension ? 'assetsManager.aboutExtension' : 'assetsManager.aboutFileType')}
                </TN_Button>
            </div>
            {openError && <p role="alert" className={styles.error}>{openError}</p>}
        </div>
    </GalleryDialog>
        {showExtensionInfo && <GalleryDialog title={t('assetsManager.aboutExtensionTitle', {
            extension: extensionInfo.extension ? `.${extensionInfo.extension}` : t('assetsManager.noExtension'),
        })} maxWidth="600px" inactive={inactive} onClose={() => setShowExtensionInfo(false)}>
            <div className={styles.extensionInfo}>
                {extensionInfo.title && <h3>{extensionInfo.title}</h3>}
                <p>{extensionInfo.description || t(extensionInfo.extension
                    ? 'assetsManager.unknownExtension' : 'assetsManager.missingExtension')}</p>
                <p className={styles.extensionHint}>{t('assetsManager.extensionHint')}</p>
            </div>
            <div className={styles.actions}>
                <TN_Button variant="secondary" onClick={() => setShowExtensionInfo(false)}>{t('common.close')}</TN_Button>
            </div>
        </GalleryDialog>}
    </>;
}
