import { lazy, Suspense, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TN_Loading } from '../../TNDesignSystem/Animation';
import styles from './tab_story.module.css';

const FlowDesignSystem = lazy(() => import('../../FlowDesignSystem/main.jsx'));

export default function FlowViewLoading({ view, isActive = true, hidden = false, ...props }) {
    const { t } = useTranslation();
    const [readyViews, setReadyViews] = useState([]);
    const onViewReady = useCallback(id => {
        setReadyViews(current => current.includes(id) ? current : [...current, id]);
    }, []);
    const loading = !readyViews.includes(view);

    return <div className={styles.flowViewLoadingHost} hidden={hidden} aria-busy={loading}>
        {/* Keep layout measurable while React Flow initializes its viewport and nodes. */}
        <div className={styles.flowViewContent} data-loading={loading} inert={loading}>
            <Suspense fallback={null}>
                <FlowDesignSystem {...props} view={view} isActive={isActive && !loading}
                    onViewReady={onViewReady} />
            </Suspense>
        </div>
        {/* Stay mounted through completion so AnimatePresence can finish fading out. */}
        <TN_Loading loading={loading && isActive && !hidden} fullscreen={false} label={t('common.loading')} />
    </div>;
}
