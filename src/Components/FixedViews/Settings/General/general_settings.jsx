import { useEffect, useState } from "react";
import { Cookie } from 'lucide-react';
import { Sun, Moon, OS, WallPaper, Languages, Search, Check, PaintPalette, Speaker, ListView, Import } from '../../../../assets/IconList';
import { usesNativeBrowser } from '../../../Browser/platform';
import { SettingsField, SettingsListView, SettingsRow, SettingsSelect, SettingsToggle } from "../shared/SettingsListView";
import TN_Slider from '../../../TNDesignSystem/TN_Slider';
import BackgroundDialog from "./background_dialog";
import AccentColorDialog from './accent_color_dialog';
import { getAccentColor } from '../../../../Constants/accentColors';
import { BACKGROUND_PALETTE_COLORS, normalizeBackgroundPath } from "../../../../Constants/colors";
import { useTranslation } from "react-i18next";
import { useAppSettings } from "../../../../store/saving/appSettings";
import { useTabStore } from "../../../../store/tabStore";
import { useToastStore } from "../../../../store/toastStore";
import { useBackgroundSettings } from "../shared/useBackgroundSettings";
import styles from "../SettingsView.module.css";

const themeOptions = [
    { value: "Light Theme", key: "light", icon: Sun },
    { value: "Dark Theme", key: "dark", icon: Moon },
    { value: "System Theme", key: "system", icon: OS },
];

function ThemePreview({ mode }) {
    const modes = mode === 'system' ? ['light', 'dark'] : [mode];
    return (
        <span className={styles.themePreview} data-mode={mode} aria-hidden="true">
            {modes.map((appearance) => (
                <span key={appearance} className={styles.previewApp} data-mode={appearance}>
                    <span className={styles.previewSidebar}><i /><i /><i /></span>
                    <span className={styles.previewPanel}><i /><i /><i /></span>
                </span>
            ))}
        </span>
    );
}

export default function GeneralSettings() {
    const { t } = useTranslation();
    const settings = useAppSettings((state) => state.settings);
    const updateSetting = useAppSettings((state) => state.updateSetting);
    const addTab = useTabStore((state) => state.addTab);
    const addToast = useToastStore((state) => state.addToast);
    const { selectedBgImage, setSelectedBgImage, wholeImageList, fetchImageList, handleAddBackgroundImage } = useBackgroundSettings(settings.bgimage?.path);
    const [isBackgroundDialogOpen, setIsBackgroundDialogOpen] = useState(false);
    const [isAccentDialogOpen, setIsAccentDialogOpen] = useState(false);
    const accent = getAccentColor(settings.accentColor);
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    const currentTheme = settings.theme === "System Theme" ? systemTheme : settings.theme === "Dark Theme" ? "dark" : "light";
    const selectedBgImageName = settings.bgimage?.name || settings.bgimage?.path?.split(/[\\/]/).pop() || t("common.notSelected");
    const localizedBgImageName = !normalizeBackgroundPath(settings.bgimage?.path)
        ? t("settings.backgroundDialog.noColor")
        : selectedBgImageName === "単色背景" ? t("settings.background.solidColor")
        : selectedBgImageName === "背景" ? t("settings.background.image") : selectedBgImageName;

    useEffect(() => {
        if (isBackgroundDialogOpen) fetchImageList().catch(console.error);
    }, [isBackgroundDialogOpen, fetchImageList]);

    const setThemeMode = (option) => {
        if (settings.theme === option.value) return;
        updateSetting("theme", option.value);
        addToast(t("settings.theme.changed", { theme: t(`settings.theme.names.${option.key}`) }), "info");
    };

    return (
        <div className={styles.groups}>
            <SettingsListView title={t("settings.design.appearance")}>
                <fieldset className={styles.themePicker}>
                    <legend>{t("settings.design.theme")}</legend>
                    <div className={styles.themeOptions}>
                        {themeOptions.map((option) => {
                            const Icon = option.icon;
                            return <label key={option.key} className={styles.themeOption} data-selected={settings.theme === option.value}>
                                <input type="radio" name="settings-theme" value={option.value} checked={settings.theme === option.value} onChange={() => setThemeMode(option)} />
                                <ThemePreview mode={option.key} />
                                <span className={styles.themeLabel}><Icon size={16} aria-hidden="true" />{t(`settings.design.${option.key}`)}<span className={styles.themeCheck} aria-hidden="true">{settings.theme === option.value && <Check size={14} />}</span></span>
                            </label>;
                        })}
                    </div>
                </fieldset>
                <SettingsRow icon={<WallPaper size={20} />} title={t("settings.background.title")} description={localizedBgImageName}
                    onClick={() => { setSelectedBgImage(normalizeBackgroundPath(settings.bgimage?.path)); setIsBackgroundDialogOpen(true); }} />
                <SettingsRow icon={<PaintPalette size={20} />} title={t('settings.accentColor.title')}
                    description={t(`settings.accentColor.colors.${accent.id}`)} onClick={() => setIsAccentDialogOpen(true)} />
            </SettingsListView>

            <SettingsListView title={t('settings.generalSound.title')}>
                <SettingsRow icon={<Speaker size={20} />} title={t('settings.generalSound.enabled')}
                    fields={<>
                        <SettingsField label={t('settings.design.playSound')}>
                            <SettingsToggle label={t('settings.generalSound.enabled')} isOn={settings.generalSoundEnabled ?? true}
                                onToggle={() => updateSetting('generalSoundEnabled', !(settings.generalSoundEnabled ?? true))} />
                        </SettingsField>
                        <SettingsField label={t('settings.design.volume')}>
                            <div className={styles.rangeControl}>
                                <div className={styles.sliderWrap}><TN_Slider min={0} max={100} value={settings.generalSoundVolume ?? 100}
                                    scale={0.7} aria-label={t('settings.generalSound.volume')}
                                    onChange={value => updateSetting('generalSoundVolume', value)} /></div>
                                <output>{settings.generalSoundVolume ?? 100}<span>%</span></output>
                            </div>
                        </SettingsField>
                    </>} />
            </SettingsListView>

            <SettingsListView title={t("settings.design.language")}>
                <SettingsRow icon={<Languages size={20} />} title={t("settings.language.title")} description={t("settings.language.description")}
                    control={<SettingsSelect label={t("settings.language.title")} options={[{ value: "ja", label: t("settings.language.japanese") }, { value: "en", label: "English" }]}
                        value={settings.language} onChange={(value) => updateSetting("language", value)} />} />
            </SettingsListView>

            <SettingsListView title={t("settings.design.web")}>
                <SettingsRow icon={<Search size={20} />} title={t("settings.searchEngine.title")} description={t("settings.searchEngine.description")}
                    control={<SettingsSelect label={t("settings.searchEngine.title")} options={["Google", "Bing", "DuckDuckGo", "Yahoo"].map((value) => ({ value, label: value }))}
                        value={settings.SearchingEngine || "Google"} onChange={(value) => updateSetting("SearchingEngine", value)} />} />
                {usesNativeBrowser() && <SettingsRow icon={<Import size={20} />} title={t('settings.downloadDestination.title')}
                    control={<SettingsSelect label={t('settings.downloadDestination.title')}
                        options={['local', 'assets'].map(value => ({ value, label: t(`settings.downloadDestination.${value}`) }))}
                        value={settings.browserDownloadDestination === 'assets' ? 'assets' : 'local'}
                        onChange={value => updateSetting('browserDownloadDestination', value)} />} />}
                {usesNativeBrowser() && [["browserHistory", ListView], ["browserCookies", Cookie]].map(([type, Icon]) => {
                    const title = t(`${type}.title`);
                    return <SettingsRow key={type} icon={<Icon size={20} />} title={title} onClick={() => addTab(type, title)} />;
                })}
            </SettingsListView>
            <AccentColorDialog isOpen={isAccentDialogOpen} onClose={() => setIsAccentDialogOpen(false)} />
            <BackgroundDialog isBackgroundDialogOpen={isBackgroundDialogOpen} setIsBackgroundDialogOpen={setIsBackgroundDialogOpen}
                settings={settings} selectedBgImage={selectedBgImage} setSelectedBgImage={setSelectedBgImage}
                wholeImageList={wholeImageList} updateSetting={updateSetting} currentTheme={currentTheme}
                solidColors={BACKGROUND_PALETTE_COLORS} onAddImageClick={handleAddBackgroundImage} />
        </div>
    );
}

