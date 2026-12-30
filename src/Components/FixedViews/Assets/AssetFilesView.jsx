import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useTranslation } from 'react-i18next';
import { Docx, Images, ListView, MD, Page, PDF, TXT } from '../../../assets/IconList';
import { photoSource } from '../../../assets/photoImages';
import { TN_Button, TN_TextField } from '../../TNDesignSystem';
import EmptyState from '../../EmptyState';
import GalleryCard from '../Image/GalleryCard';
import { GalleryDialog } from '../Image/ImageDialogs';
import { IMAGE_GAP, IMAGE_META_HEIGHT, layoutGallery } from '../Image/imageGallery';
import galleryStyles from '../Image/ImageView.module.css';
import { listenToBrowserDownloads } from '../../Browser/browserDownloadNotifications';
import { usesNativeBrowser } from '../../Browser/platform';
import { fileExtension, getAssetPreview } from './assetFileTypes';
import DocumentThumbnail from './DocumentThumbnail';
import FilePreview from './FilePreview';
import styles from './AssetsManager.module.css';

const fileIcons = new Map([
    ['docx', Docx],
    ['markdown', MD],
    ['md', MD],
    ['pdf', PDF],
    ['txt', TXT],
]);
function AssetIcon({ name, image, size }) {
    const extension = fileExtension(name);
    if (image || getAssetPreview(extension).kind === 'image') return <Images size={size} aria-hidden="true" />;

    const Icon = fileIcons.get(extension);
    if (Icon) return <Icon size={size} aria-hidden="true" />;
    if (!extension) return <Page size={size} aria-hidden="true" />;

    return <span className={styles.fileTypeIcon} aria-hidden="true">
        <Page size={size} />
        <span className={styles.extension} title={extension.toUpperCase()}>{extension.toUpperCase()}</span>
    </span>;
}

function FileDialog({ action, busy, error, onClose, onConfirm }) {
    const { t } = useTranslation();
    const rename = action.type === 'rename';
    const [name, setName] = useState(action.name);

    return <GalleryDialog onClose={onClose} initialFocus="[data-initial-focus]"
        title={t(rename ? 'assetsManager.renameTitle' : 'common.deleteConfirmation')}>
        <form aria-busy={busy} onSubmit={event => {
            event.preventDefault();
            if (!busy) onConfirm(name);
        }}>
            {rename ? <>
                <label htmlFor="asset-file-name">{t('assetsManager.fileName')}</label>
                <TN_TextField id="asset-file-name" data-initial-focus value={name}
                    onChange={event => setName(event.target.value)} disabled={busy} required autoComplete="off" />
            </> : <p>{t('assetsManager.deleteMessage', { name: action.name })}</p>}
            {error && <p role="alert" className={styles.error}>{error}</p>}
            <div className={styles.actions}>
                <TN_Button variant="secondary" disabled={busy} onClick={onClose}
                    data-initial-focus={rename ? undefined : ''}>{t('common.cancel')}</TN_Button>
                <TN_Button type="submit" variant={rename ? 'proceed' : 'danger'}
                    disabled={busy || (rename && (!name.trim() || name === action.name))}>
                    {t(rename ? 'common.rename' : 'common.delete')}
                </TN_Button>
            </div>
        </form>
    </GalleryDialog>;
}

export default function AssetFilesView({ revision, imageList, collection, label, onOpenImage }) {
    const { t, i18n } = useTranslation();
    const [files, setFiles] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [openError, setOpenError] = useState('');
    const [busy, setBusy] = useState(false);
    const [action, setAction] = useState(null);
    const [dialogError, setDialogError] = useState('');
    const [preview, setPreview] = useState(null);
    const [dimensions, setDimensions] = useState({});
    const [galleryWidth, setGalleryWidth] = useState(0);
    const gallery = useRef(null);
    const operation = useRef(false);
    const listRequest = useRef(0);
    const load = useCallback(async () => {
        const request = ++listRequest.current;
        setLoading(true);
        setLoadError('');
        try {
            const result = await invoke('list_asset_files');
            if (request === listRequest.current) setFiles(result);
        } catch (error) {
            if (request === listRequest.current) setLoadError(String(error));
        } finally {
            if (request === listRequest.current) setLoading(false);
        }
    }, []);
    useEffect(() => {
        if (!usesNativeBrowser()) {
            void load();
            return;
        }
        let active = true;
        const subscription = listenToBrowserDownloads(payload => {
            if (active && payload.status === 'imported' && payload.collection !== 'images') void load();
        }).catch(console.error);
        void subscription.then(() => { if (active) void load(); });
        return () => {
            active = false;
            listRequest.current++;
            void subscription.then(unlisten => unlisten?.());
        };
    }, [load]);
    useEffect(() => { if (revision) void load(); }, [load, revision]);

    useLayoutEffect(() => {
        const element = gallery.current;
        const measure = () => setGalleryWidth(element.getBoundingClientRect().width);
        const observer = new ResizeObserver(measure);
        measure();
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        setPreview(null);
        setAction(null);
    }, [collection]);

    const perform = async (task, report) => {
        if (operation.current) return;
        operation.current = true;
        setBusy(true);
        report('');
        try { await task(); }
        catch (error) { report(String(error)); }
        finally {
            operation.current = false;
            setBusy(false);
        }
    };

    const requestAction = (type, name) => {
        setDialogError('');
        setAction({ type, name });
    };
    const confirmAction = newName => perform(async () => {
        const { name, type } = action;
        if (type === 'rename') {
            const renamed = await invoke('rename_asset_file', { name, newName });
            const nextPreview = collection === 'all' || renamed.collection === collection ? renamed : null;
            setPreview(current => current?.name === name ? nextPreview : current);
        } else {
            await invoke('delete_asset_file', { name });
            setPreview(current => current?.name === name ? null : current);
        }
        setAction(null);
        await load();
    }, setDialogError);

    const locale = i18n.resolvedLanguage;
    const sizeFormat = new Intl.NumberFormat(locale, { style: 'unit', unit: 'byte' });
    const images = imageList?.wholeImageList;
    const sorted = useMemo(() => {
        const visibleFiles = files.filter(file => collection === 'all' || file.collection === collection);
        const rows = [...visibleFiles, ...(images?.map(image => ({ name: image.name, image })) ?? [])];
        return rows.sort((a, b) => a.name.localeCompare(b.name, locale, { numeric: true }));
    }, [files, images, collection, locale]);
    const layout = useMemo(() => layoutGallery(sorted, galleryWidth, entry => entry.image && dimensions[entry.image.path]),
        [sorted, galleryWidth, dimensions]);
    const listLoading = loading || imageList?.loading;
    const EmptyIcon = imageList ? ListView : Page;
    const active = collection !== 'images';

    const openFilePreview = entry => {
        setOpenError('');
        setPreview(entry);
    };

    return <div className={galleryStyles.container}>
        {listLoading && <p role="status">{t('common.loading')}</p>}
        {loadError && <div role="alert" className={styles.error}>
            <p>{t('assetsManager.loadFailed', { error: loadError })}</p>
            <TN_Button variant="secondary" onClick={load}>{t('imageLibrary.retry')}</TN_Button>
        </div>}
        {imageList?.listError && <div role="alert" className={styles.error}>
            <p>{t('common.errorWithDetail', { message: t('notice.imageListFailed'), error: imageList.listError })}</p>
            <TN_Button variant="secondary" onClick={imageList.loadImages}>{t('imageLibrary.retry')}</TN_Button>
        </div>}
        {!listLoading && !loadError && !imageList?.listError && !sorted.length &&
            <EmptyState icon={<EmptyIcon size={32} aria-hidden="true" />}
                message={t(imageList ? 'assetsManager.emptyAll' : 'assetsManager.empty')} className={styles.empty} />}
        <div ref={gallery} className={galleryStyles.gallery} role="list" aria-label={label}
            aria-busy={busy || Boolean(listLoading)}
            style={{ height: layout.height, '--image-meta-height': `${IMAGE_META_HEIGHT}px`, '--image-gap': `${IMAGE_GAP}px` }}>
            {layout.items.map((item, index) => {
                const { name, size, image } = item.entry;
                const renderCard = (thumbnail, detail) => <GalleryCard key={image ? `image:${image.path}` : `file:${name}`}
                    layout={item} index={index} ready name={name} disabled={busy}
                    label={t(image ? 'imageLibrary.openPreview' : 'assetsManager.previewNamed', { name })}
                    onClick={image ? () => onOpenImage(image, dimensions[image.path]) : () => openFilePreview(item.entry)}
                    thumbnail={thumbnail}
                    icon={<AssetIcon name={name} image={image} size={15} />}
                    description={image ? t(`imageLibrary.kind.${image.kind}`) : sizeFormat.format(size)} detail={detail} />;
                if (image) {
                    const imageSize = dimensions[image.path];
                    const thumbnail = imageSize?.failed ? <div className={galleryStyles.imageFallback}>
                        <Images size={28} aria-hidden="true" /><span>{t('imageLibrary.imageFailed')}</span>
                    </div> : <img src={photoSource(image.path)} alt="" decoding="async"
                        onLoad={event => {
                            const { naturalWidth: width, naturalHeight: height } = event.currentTarget;
                            setDimensions(current => ({ ...current, [image.path]: { width, height } }));
                        }}
                        onError={() => setDimensions(current => ({ ...current, [image.path]: { failed: true } }))} />;
                    return renderCard(thumbnail, imageSize && !imageSize.failed && `${imageSize.width} × ${imageSize.height}`);
                }

                const extension = fileExtension(name);
                const { kind } = getAssetPreview(extension);
                const fileIcon = <AssetIcon name={name} size={48} />;
                if (kind === 'pdf' || kind === 'docx') {
                    return <DocumentThumbnail key={`document:${name}:${size}`} name={name} size={size} kind={kind}
                        width={item.width} height={item.imageHeight} fallback={fileIcon}>
                        {(thumbnail, count) => renderCard(thumbnail, count && t('assetsManager.pageCount', { count }))}
                    </DocumentThumbnail>;
                }

                const isMarkdown = extension === 'md' || extension === 'markdown';
                return renderCard(<div className={styles.fileCover}>{fileIcon}</div>,
                    isMarkdown ? t('assetsManager.pageCount', { count: 1 }) : undefined);
            })}
        </div>
        {active && preview && <FilePreview key={preview.name} file={preview}
            size={sizeFormat.format(preview.size)} busy={busy} inactive={Boolean(action)} openError={openError}
            onClose={() => { if (!operation.current) setPreview(null); }}
            onOpen={() => perform(() => invoke('open_asset_file', { name: preview.name }), setOpenError)}
            onRename={() => requestAction('rename', preview.name)} onDelete={() => requestAction('delete', preview.name)} />}
        {active && action && <FileDialog key={`${action.type}:${action.name}`} action={action} busy={busy} error={dialogError}
            onClose={() => { if (!operation.current) setAction(null); }} onConfirm={confirmAction} />}
    </div>;
}
