import { useTranslation } from 'react-i18next';
import styles from '../SettingsView.module.css';

export default function FontPreview({ fontSize }) {
    const { t } = useTranslation();

    return (
        <div className={styles.writingPreview}>
            <span className={styles.previewCaption}>{t("settings.design.preview")}</span>
            <p style={{ fontSize: `${fontSize}px` }}>{t("settings.design.sample")}</p>
        </div>
    );
}
