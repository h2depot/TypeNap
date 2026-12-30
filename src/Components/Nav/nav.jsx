import React from "react";
import { BluePrint, Import, Library, Settings } from '../../assets/IconList';
import { useTabStore } from "../../store/tabStore";
import styles from "./nav.module.css";
import TN_SegmentedControl from "../TNDesignSystem/TN_SegmentedControl";
import { useTranslation } from "react-i18next";

export default function Navigation() {
    const { appMode, setAppMode } = useTabStore();
    const { t } = useTranslation();
    const fixedViews = [
        { value: 'library', label: t('library.title'), Icon: Library },
        { value: 'template', label: 'Template', Icon: BluePrint },
        { value: 'images', label: t('assetsManager.title'), Icon: Import },
        { value: 'settings', label: t('settings.title'), Icon: Settings },
    ];

    return (
        <nav className={styles.container} aria-label={t("navigation.label")}>
            <TN_SegmentedControl value={appMode} onChange={setAppMode} options={fixedViews}
                size="small" aria-label={t('navigation.label')} />
        </nav>
    );
}
