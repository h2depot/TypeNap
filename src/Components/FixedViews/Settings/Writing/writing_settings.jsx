import { Battery, Speaker, Stack, Timer, Type } from '../../../../assets/IconList';
import { useTranslation } from 'react-i18next';
import { useAppSettings } from '../../../../store/saving/appSettings';
import { useToastStore } from '../../../../store/toastStore';
import { SettingsField, SettingsListView, SettingsRow, SettingsSelect, SettingsToggle } from '../shared/SettingsListView';
import TN_Slider from '../../../TNDesignSystem/TN_Slider';
import styles from '../SettingsView.module.css';
import FontPreview from './FontPreview';
import WritingEditorSettings from './WritingEditorSettings';
import StructureEditorSettings from './StructureEditor/StructureEditorSettings';

export default function WritingSettings() {
    const { t } = useTranslation();
    const settings = useAppSettings((state) => state.settings);
    const updateSetting = useAppSettings((state) => state.updateSetting);
    const addToast = useToastStore((state) => state.addToast);

    return (
        <div className={styles.groups}>
            <SettingsListView title={t("settings.design.writing")}>
                <WritingEditorSettings />
                <StructureEditorSettings />
                <SettingsRow icon={<Type size={20} />} title={t("settings.writingFont.title")} description={t("settings.writingFont.description")}
                    fields={<>
                        <SettingsField label={t("settings.writingFont.family")}>
                            <SettingsSelect label={t("settings.writingFont.family")} options={[
                                { value: "mincho", label: t("settings.writingFont.mincho") },
                                { value: "gothic", label: t("settings.writingFont.gothic") },
                            ]} value={settings.writingFont || "gothic"} onChange={(value) => updateSetting("writingFont", value)} />
                        </SettingsField>
                        <SettingsField label={t("settings.design.fontSize")}>
                            <div className={styles.rangeControl}>
                                <div className={styles.sliderWrap}><TN_Slider min={12} max={24} value={settings.fontSize} defaultValue={settings.fontSize} scale={0.7} aria-label={t("settings.design.fontSize")} onChange={(value) => updateSetting("fontSize", value)} /></div>
                                <output>{settings.fontSize}<span>px</span></output>
                            </div>
                        </SettingsField>
                    </>}>
                    <FontPreview fontSize={settings.fontSize} />
                </SettingsRow>
                <SettingsRow icon={<Speaker size={20} />} title={t("settings.soundEffect.title")} description={t("settings.soundEffect.description")}
                    fields={<>
                        <SettingsField label={t("settings.soundEffect.sound")}>
                            <SettingsSelect label={t("settings.soundEffect.title")} options={[
                                { value: "None", label: t("settings.soundEffect.none") }, { value: "ChillWood", label: t("settings.soundEffect.chillWood") },
                                { value: "Raindrop", label: t("settings.soundEffect.raindrop") }, { value: "TypeWriter", label: t("settings.soundEffect.typeWriter") },
                            ]} value={settings.sound_effect || "None"} onChange={(value) => updateSetting("sound_effect", value)} />
                        </SettingsField>
                        <SettingsField label={t("settings.design.volume")}>
                            <div className={styles.rangeControl}>
                                <div className={styles.sliderWrap}><TN_Slider min={0} max={100} value={settings.typing_se_volume ?? 100} scale={0.7} aria-label={t("settings.soundEffect.volume")} onChange={(value) => updateSetting("typing_se_volume", value)} /></div>
                                <output>{settings.typing_se_volume ?? 100}<span>%</span></output>
                            </div>
                        </SettingsField>
                    </>} />
                <SettingsRow icon={<Stack size={20} />} title={t("settings.tabs.title")} description={t("settings.tabs.description")}
                    control={<SettingsToggle label={t("settings.tabs.title")} isOn={settings.SavingTab === "On"} onToggle={() => {
                        const nextValue = settings.SavingTab === "On" ? "Off" : "On";
                        updateSetting("SavingTab", nextValue);
                        addToast(t(nextValue === "On" ? "settings.tabs.enabled" : "settings.tabs.disabled"), "info");
                    }} />} />
            </SettingsListView>
            <SettingsListView title={t("settings.fileSaving.title")}>
                <SettingsRow icon={<Battery size={20} />} title={t("settings.batterySave.title")} description={t("settings.batterySave.description")}
                    control={<SettingsToggle label={t("settings.batterySave.title")} isOn={settings.batterySave ?? true} onToggle={() => {
                        const nextValue = !(settings.batterySave ?? true);
                        updateSetting("batterySave", nextValue);
                        addToast(t(nextValue ? "settings.batterySave.enabled" : "settings.batterySave.disabled"), "info");
                    }} />} />
                <SettingsRow icon={<Timer size={20} />} title={t("settings.autoSave.title")} description={t(settings.autoSave === false ? "settings.autoSave.manualDescription" : "settings.autoSave.description")}
                    control={<SettingsToggle label={t("settings.autoSave.title")} isOn={settings.autoSave ?? true} onToggle={() => {
                        const nextValue = !(settings.autoSave ?? true);
                        updateSetting("autoSave", nextValue);
                        addToast(t(nextValue ? "settings.autoSave.enabled" : "settings.autoSave.disabled"), "info");
                    }} />} />
            </SettingsListView>
        </div>
    );
}
