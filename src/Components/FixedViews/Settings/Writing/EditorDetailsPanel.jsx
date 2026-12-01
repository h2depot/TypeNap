import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './writing_settings.module.css';

export default function EditorDetailsPanel({ children }) {
    const { t } = useTranslation();
    const headingId = useId();

    return (
        <section className={styles.detailsPanel} aria-labelledby={headingId}>
            <h3 id={headingId} className={styles.detailsHeading}>{t('settings.specialEditor.details')}</h3>
            <div className={styles.detailsControls}>{children}</div>
        </section>
    );
}
