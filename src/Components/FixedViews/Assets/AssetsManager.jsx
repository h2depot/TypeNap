import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { useTranslation } from 'react-i18next';
import { Folder, Images, Import, ListView, Page } from '../../../assets/IconList';
import { useTabStore } from '../../../store/tabStore';
import { useImageStore } from '../../../store/imageStore';
import { useToastStore } from '../../../store/toastStore';
import { TN_Button } from '../../TNDesignSystem';
import workspaceStyles from '../../Workspace/workspace.module.css';
import ImageView from '../Image/ImageView';
import AssetFilesView from './AssetFilesView';
import styles from './AssetsManager.module.css';

const tabs = [
    { id: 'all', label: 'assetsManager.all', Icon: ListView, panel: 'list' },
    { id: 'images', label: 'navigation.images', Icon: Images, panel: 'images' },
    { id: 'files', label: 'assetsManager.files', Icon: Page, panel: 'list' },
    { id: 'otherFiles', label: 'assetsManager.otherFiles', Icon: Folder, panel: 'list' },
];

export default function AssetsManager() {
    const { t } = useTranslation();
    const instanceId = useId();
    const buttons = useRef([]);
    const collection = useTabStore(state => state.assetCollection);
    const openAssets = useTabStore(state => state.openAssets);
    const activeCollection = tabs.some(({ id }) => id === collection) ? collection : 'images';
    const selected = tabs.findIndex(({ id }) => id === activeCollection);
    const selectTab = index => openAssets(tabs[index].id);
    const [adding, setAdding] = useState(false);
    const [imagePreview, setImagePreview] = useState(null);
    const [filesRevision, setFilesRevision] = useState(0);
    const wholeImageList = useImageStore(state => state.wholeImageList);
    const fetchImageList = useImageStore(state => state.fetchImageList);
    const [loading, setLoading] = useState(true);
    const [listError, setListError] = useState('');
    const loadRequest = useRef(0);

    const loadImages = useCallback(async () => {
        const request = ++loadRequest.current;
        setLoading(true);
        setListError('');
        try {
            await fetchImageList();
        } catch (error) {
            if (request === loadRequest.current) setListError(String(error));
        } finally {
            if (request === loadRequest.current) setLoading(false);
        }
    }, [fetchImageList]);

    useEffect(() => {
        void loadImages();
        return () => { loadRequest.current++; };
    }, [loadImages]);

    const imageList = { wholeImageList, loading, listError, loadImages };

    const addFiles = async () => {
        if (adding) return;
        setAdding(true);
        const imported = new Set();
        const failures = [];
        try {
            const picked = await open({ multiple: true, directory: false, title: t('assetsManager.add') });
            if (!picked) return;
            for (const source of Array.isArray(picked) ? picked : [picked]) {
                try {
                    const asset = await invoke('import_asset_file', { source });
                    imported.add(asset.collection);
                } catch (error) {
                    failures.push(`${source.split(/[\\/]/).pop()} — ${String(error)}`);
                }
            }
            if (imported.has('files') || imported.has('otherFiles')) setFilesRevision(revision => revision + 1);
            const current = useTabStore.getState();
            if (imported.size === 1 && current.appMode === 'images' && current.assetCollection !== 'all') {
                openAssets([...imported][0]);
            }
            if (imported.has('images')) await loadImages();
        } catch (error) {
            failures.push(String(error));
        } finally {
            if (failures.length) {
                useToastStore.getState().addToast(t('common.errorWithDetail', {
                    message: t('assetsManager.addFailed'), error: failures.join('\n'),
                }), 'error');
            }
            setAdding(false);
        }
    };

    const onTabKeyDown = event => {
        let next;
        if (event.key === 'ArrowLeft') next = (selected - 1 + tabs.length) % tabs.length;
        else if (event.key === 'ArrowRight') next = (selected + 1) % tabs.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = tabs.length - 1;
        else return;
        event.preventDefault();
        selectTab(next);
        buttons.current[next]?.focus();
    };

    return <div className={styles.manager}>
        <div className={styles.header}>
            <div className={`${styles.tabs} ${workspaceStyles.tab_theme}`} role="tablist"
                aria-label={t('assetsManager.title')} onKeyDown={onTabKeyDown}
                style={{ '--asset-tab-count': tabs.length, '--asset-tab-index': selected }}>
                <div className={`${workspaceStyles.tab_selection} ${styles.selection}`} aria-hidden="true" />
                {tabs.map(({ id, label, Icon, panel }, index) => <button key={id} type="button" role="tab"
                    className={`${styles.tab} ${workspaceStyles.tab} ${index === selected ? workspaceStyles.tab_active : ''}`}
                    ref={button => { buttons.current[index] = button; }}
                    id={`${instanceId}-${id}-tab`} aria-controls={`${instanceId}-${panel}-panel`}
                    aria-selected={index === selected} tabIndex={index === selected ? 0 : -1}
                    onClick={() => selectTab(index)}>
                    <span className={workspaceStyles.tab_icon}><Icon size={16} aria-hidden="true" /></span>
                    <span className={workspaceStyles.tab_text}>{t(label)}</span>
                </button>)}
            </div>
            <TN_Button variant="proceed" onClick={addFiles} disabled={adding}>
                <Import size={18} aria-hidden="true" />{t(adding ? 'assetsManager.adding' : 'assetsManager.add')}
            </TN_Button>
        </div>
        <section role="tabpanel" tabIndex={0} id={`${instanceId}-images-panel`}
            aria-labelledby={`${instanceId}-images-tab`} hidden={activeCollection !== 'images'}>
            <ImageView {...imageList} preview={imagePreview} setPreview={setImagePreview} />
        </section>
        <section role="tabpanel" tabIndex={0} id={`${instanceId}-list-panel`}
            aria-labelledby={`${instanceId}-${activeCollection}-tab`}
            hidden={activeCollection === 'images'}>
            <AssetFilesView revision={filesRevision} collection={activeCollection}
                label={t(tabs[selected].label)}
                imageList={activeCollection === 'all' ? imageList : undefined}
                onOpenImage={(image, size) => setImagePreview({ image, size })} />
        </section>
    </div>;
}
