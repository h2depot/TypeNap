import { useEffect } from 'react';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { useTranslation } from 'react-i18next';
import { useToastStore } from '../../store/toastStore';
import { useImageStore } from '../../store/imageStore';
import { useTabStore } from '../../store/tabStore';
import { usesNativeBrowser } from './platform';

export function listenToBrowserDownloads(handler) {
    return getCurrentWebview().listen('browser-download-result', ({ payload }) => handler(payload));
}

export function useBrowserDownloadNotifications() {
    const { t } = useTranslation();

    useEffect(() => {
        if (!usesNativeBrowser()) return;

        let active = true;
        const listener = listenToBrowserDownloads(payload => {
            if (!active) return;
            const { addToast } = useToastStore.getState();
            if (payload.status === 'imported') {
                if (payload.collection === 'images') {
                    void useImageStore.getState().fetchImageList().catch(() => {});
                }
                addToast(<>
                    {t('search.downloadImported', { name: payload.name })}{' '}
                    <button type="button" className="browser-download-reveal"
                        onClick={() => useTabStore.getState().openAssets(payload.collection)}>
                        {t('search.downloadOpenAssets')}
                    </button>
                </>, 'success');
                return;
            }
            if (payload.status !== 'saved') {
                addToast(t(payload.status === 'importFailed' ? 'search.downloadImportFailed' : 'search.downloadFailed'), 'error');
                return;
            }

            const name = payload.path.split(/[\\/]/).pop();
            const reveal = () => revealItemInDir(payload.path).catch(() => {
                addToast(t('search.downloadRevealFailed'), 'error');
            });
            addToast(<>
                {t('search.downloadSaved', { name })}{' '}
                <button type="button" className="browser-download-reveal" onClick={reveal}>
                    {t('search.downloadReveal')}
                </button>
            </>, 'success');
        }).catch(console.error);

        return () => {
            active = false;
            void listener.then(unlisten => unlisten?.());
        };
    }, [t]);
}
