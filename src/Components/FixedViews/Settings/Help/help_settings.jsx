import React, { useState } from "react";
import { Keyboard, Scale } from '../../../../assets/IconList';
import { useTranslation } from "react-i18next";
import creatorMark from "../../../../assets/creator-credit-mark.svg";
import creatorWordmark from "../../../../assets/creator-credit-wordmark.svg";
import { SettingsListView, SettingsRow } from "../shared/SettingsListView";
import ShortcutDialog from "./shortcut_dialog";
import LicenseDialog from "./license_dialog";
import styles from "../SettingsView.module.css";

export default function HelpSettings() {
    const { t } = useTranslation();
    const [isShortcutDialogOpen, setIsShortcutDialogOpen] = useState(false);
    const [isLicenseDialogOpen, setIsLicenseDialogOpen] = useState(false);

    return (
        <>
            <SettingsListView title={t("settings.design.resources")}>
                <SettingsRow
                    icon={<Keyboard size={20} />}
                    title={t("settings.shortcuts.title")}
                    description={t("settings.shortcuts.description")}
                    onClick={() => setIsShortcutDialogOpen(true)}
                />

                <SettingsRow
                    icon={<Scale size={20} />}
                    title={t("settings.licenses.title")}
                    description={t("settings.licenses.description")}
                    onClick={() => setIsLicenseDialogOpen(true)}
                />
            </SettingsListView>
            <p className={styles.developerCredit}>
                <img src={creatorMark} alt="" width={25} height={25} />
                <span className={styles.developerCreditText}>
                    {t("settings.help.developedBy")}
                    <img src={creatorWordmark} alt="H2DEPOT" width={79} height={12} />
                </span>
            </p>
            <ShortcutDialog
                isOpen={isShortcutDialogOpen}
                onClose={() => setIsShortcutDialogOpen(false)}
            />
            <LicenseDialog
                isOpen={isLicenseDialogOpen}
                onClose={() => setIsLicenseDialogOpen(false)}
            />
        </>
    );
}
