import { useEffect, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ZoomIn } from '../../../assets/IconList';
import { browserPageZoom } from '../../Browser/browserPageZoom';
import { useToastStore } from '../../../store/toastStore';
import styles from './tab_search.module.css';

export default function BrowserPageZoom({ label }) {
    const { t, i18n } = useTranslation();
    const [zoom, setZoom] = useState(null);
    const [applying, setApplying] = useState(false);

    useEffect(() => {
        if (applying) return;
        let active = true;
        let timer;
        // Read the live WebView scale while the menu is open. Native zoom
        // shortcuts and navigation can change it independently of this menu.
        const refresh = async () => {
            try {
                const current = await browserPageZoom(label, 'read');
                if (active) setZoom(current);
            } catch {
                if (active) setZoom(null);
            } finally {
                if (active) timer = setTimeout(refresh, 300);
            }
        };
        void refresh();
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [applying, label]);

    const change = async (action, available) => {
        if (applying || !available) return;
        setApplying(true);
        try {
            setZoom(await browserPageZoom(label, action));
        } catch (error) {
            useToastStore.getState().addToast(t('common.errorWithDetail', {
                message: t('search.pageZoomError'), error: String(error),
            }), 'error');
        } finally {
            setApplying(false);
        }
    };

    const percent = zoom?.scale.toLocaleString(i18n.resolvedLanguage, { style: 'percent' }) ?? '—';
    return (
        <div className={styles.browserZoom} role="group" aria-label={t('search.pageZoom')} aria-busy={applying}>
            <span className={styles.browserZoomLabel}>
                <ZoomIn size={17} aria-hidden="true" />
                {t('search.pageZoom')}
            </span>
            <button type="button" role="menuitem" className={styles.browserZoomStep}
                aria-label={t('search.pageZoomOut')} aria-disabled={!zoom?.canZoomOut}
                onClick={() => change('zoomOut', zoom?.canZoomOut)}>
                <Minus size={16} aria-hidden="true" />
            </button>
            <button type="button" role="menuitem" className={styles.browserZoomPercent}
                title={t('search.pageZoomReset')} aria-label={`${percent} · ${t('search.pageZoomReset')}`}
                aria-disabled={!zoom || zoom.scale === 1}
                onClick={() => change('reset', zoom && zoom.scale !== 1)}>
                {percent}
            </button>
            <button type="button" role="menuitem" className={styles.browserZoomStep}
                aria-label={t('search.pageZoomIn')} aria-disabled={!zoom?.canZoomIn}
                onClick={() => change('zoomIn', zoom?.canZoomIn)}>
                <Plus size={16} aria-hidden="true" />
            </button>
        </div>
    );
}
