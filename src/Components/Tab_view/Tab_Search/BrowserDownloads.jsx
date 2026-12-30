import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { useTranslation } from 'react-i18next';
import { Import } from '../../../assets/IconList';
import { useTabStore } from '../../../store/tabStore';
import { useToastStore } from '../../../store/toastStore';
import { TN_Button, TN_ListItem, TN_ListView } from '../../TNDesignSystem';
import { AppSurface } from '../../Workspace/AppBackground';
import styles from './BrowserHistory.module.css';

export default function BrowserDownloads({ isActive }) {
    const { t, i18n } = useTranslation();
    const [entries, setEntries] = useState(null);
    const [loadError, setLoadError] = useState(false);
    const [writeError, setWriteError] = useState(false);
    const [revision, setRevision] = useState(0);
    const request = useRef(0);

    useEffect(() => {
        if (!isActive) return;
        let active = true;
        const refresh = async () => {
            const current = ++request.current;
            try {
                const list = await invoke('browser_download_history');
                if (active && current === request.current) {
                    setEntries(list);
                    setLoadError(false);
                }
            } catch (error) {
                if (active && current === request.current) setLoadError(true);
                console.error(error);
            }
        };
        const subscription = getCurrentWebview().listen('browser-download-history-changed', ({ payload }) => {
            if (!active) return;
            if (payload) setWriteError(true);
            void refresh();
        }).catch(console.error);
        void subscription.then(() => { if (active) void refresh(); });
        return () => {
            active = false;
            void subscription.then(unlisten => unlisten?.());
        };
    }, [isActive, revision]);

    const formatter = new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: 'medium', timeStyle: 'short' });
    const openLocation = result => {
        if (result.status === 'imported') {
            useTabStore.getState().openAssets(result.collection);
        } else if (result.status === 'saved') {
            void revealItemInDir(result.path).catch(() => {
                useToastStore.getState().addToast(t('search.downloadRevealFailed'), 'error');
            });
        }
    };

    return <div className={styles.history}>
        <AppSurface />
        <div className={styles.scroll}>
            <div className={styles.content}>
                <header className={styles.header}><h1><Import size={24} aria-hidden="true" />{t('browserDownloads.title')}</h1></header>
                {loadError && <div className={styles.notice} role="alert">
                    <p>{t('browserDownloads.loadFailed')}</p>
                    <TN_Button variant="secondary" onClick={() => setRevision(value => value + 1)}>{t('browserHistory.retry')}</TN_Button>
                </div>}
                {writeError && <p className={styles.notice} role="alert">{t('browserDownloads.writeFailed')}</p>}
                {!entries && !loadError && <p role="status">{t('common.loading')}</p>}
                {entries?.length === 0 && !loadError && <p className={styles.empty}>{t('browserDownloads.empty')}</p>}
                {!!entries?.length && <TN_ListView role="list" aria-label={t('browserDownloads.title')} maxWidth="100%">
                    {entries.map(({ id, completedAt, suggestedName, destination, result }) => {
                        const name = result.name ?? result.path?.split(/[\\/]/).pop() ?? suggestedName ?? t('browserDownloads.unknownName');
                        const details = [formatter.format(completedAt), destination && t(`settings.downloadDestination.${destination}`),
                            t(`browserDownloads.status.${result.status}`)].filter(Boolean).join(' · ');
                        const action = result.status === 'saved' ? 'search.downloadReveal'
                            : result.status === 'imported' ? 'search.downloadOpenAssets' : null;
                        return <TN_ListItem key={id} role="listitem" title={<span title={name}>{name}</span>} description={details}
                            control={action && <TN_Button variant="secondary" size="small" onClick={() => openLocation(result)}>{t(action)}</TN_Button>} />;
                    })}
                </TN_ListView>}
            </div>
        </div>
    </div>;
}
