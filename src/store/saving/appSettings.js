import { create } from "zustand";
import { LazyStore } from "@tauri-apps/plugin-store";
import { locale } from "@tauri-apps/plugin-os";
import { useToastStore } from "../toastStore";
import i18next from "../languageController";
import { normalizeImagePath } from '../../utils/imagePaths.js';
import { withImageReferenceWrite } from '../imageReferenceWrites.js';
import { configureFlowAutoSave } from '../../Components/FlowDesignSystem/flowPersistence.js';
import { DEFAULT_ACCENT_COLOR } from '../../Constants/accentColors.js';

const showErrorToast = (message, error) => {
  useToastStore.getState().addToast(i18next.t("common.errorWithDetail", { message, error: String(error) }), "error");
};

const store = new LazyStore("settings.json");

const defaultSettings = {
  settings_version: "0.1.0",
  theme: "System Theme", // "Light Theme", "Dark Theme", "System Theme"
  accentColor: DEFAULT_ACCENT_COLOR,
  language: "ja", // "ja", "en"
  sound_effect: "None", // "None", "ChillWood", "Raindrop", "TypeWriter"
  typing_se_volume: 100, // 0~100 (%)
  generalSoundEnabled: true,
  generalSoundVolume: 100, // 0~100 (%); UI setting, playback integration follows later
  bgimage: {},
  fontSize: 16, // 12~24
  writingFont: "gothic", // "mincho", "gothic"
  specialEditor: "none", // "none", "manuscript", "paper"
  defaultEditorLineCount: false,
  structureEditor: "default", // "default", "paper"
  structurePaperFormat: "a4",
  structurePaperColor: "white",
  structurePaperPageDirection: "down",
  paperFormat: "a4", // "a3", "a4", "a5", "letter", "legal"
  paperColor: "white", // "white", "legalPad"
  paperUnderlines: false,
  paperLineCount: false,
  paperPageDirection: "down", // "down", "left"
  manuscriptPageSize: 400, // 200, 400, 600; always 20 characters per column
  manuscriptFishTail: true,
  manuscriptPageDirection: "left", // "down", "left"
  manuscriptTitlePosition: "outside", // "outside", "inside"
  SavingTab: "On", // "On", "Off"
  autoSave: true, // Save document, JSON, GraphMap and Tabular edits automatically
  batterySave: true, // Save edited workspaces when the battery is low
  SearchingEngine: "Google", // "Google", "Bing", "DuckDuckGo", "Yahoo"
  browserDownloadDestination: "local", // "local" or "assets"
};

export const useAppSettings = create((set, get) => ({
  settings: defaultSettings,
  isReady: false,

  initSettings: async (version) => {
    try {
      const loadedSettings = {};

      if (version === "0.1.0") {
        let hasMissingSettings = false;

        for (const key of Object.keys(defaultSettings)) {
          const savedValue = await store.get(key);
          const isMissing = savedValue == null;
          const initialValue = isMissing && key === "language"
            ? (await locale())?.toLowerCase().startsWith("ja") ? "ja" : "en"
            : defaultSettings[key];
          loadedSettings[key] = isMissing ? initialValue : savedValue;

          if (isMissing) {
            await store.set(key, initialValue);
            hasMissingSettings = true;
          }
        }

        const background = loadedSettings.bgimage;
        if (background?.path && normalizeImagePath(background.path) !== background.path) {
          loadedSettings.bgimage = { ...background, path: normalizeImagePath(background.path) };
          await store.set('bgimage', loadedSettings.bgimage);
          hasMissingSettings = true;
        }

        if (hasMissingSettings) {
          await store.save();
        }
      }

      set((state) => ({
        settings: {
          ...state.settings,
          ...loadedSettings
        },
        isReady: true,
      }));
    } catch (error) {
      showErrorToast(i18next.t("notice.settingsLoadFailed"), error);
      console.error("Failed to load settings:", error);
      set({ isReady: true });
    }
  },

  updateSetting: (key, value) => {
    // Apply the mode immediately, even while a document write holds the IPC queue.
    const modeChanged = key === 'autoSave' && get().settings.autoSave !== value;
    if (modeChanged) set(state => ({ settings: { ...state.settings, autoSave: value } }));
    return withImageReferenceWrite(async () => {
      if (key === 'bgimage' && value?.path) value = { ...value, path: normalizeImagePath(value.path) };
      let stateChanged = modeChanged;
      if (key !== 'autoSave') set((state) => {
        if (state.settings[key] === value) {
          return state;
        }
        stateChanged = true;
        return {
          settings: {
            ...state.settings,
            [key]: value,
          },
        };
      });

      if (!stateChanged) return;

      try {
        await store.set(key, value);
        await store.save();
      } catch (error) {
        showErrorToast(i18next.t("notice.settingsSaveFailed"), error);
        console.error(`Failed to save setting [${key}]:`, error);
      }
    });
  },
}));

useAppSettings.subscribe((state, previous) => {
  if (state.settings.autoSave !== previous.settings.autoSave)
    configureFlowAutoSave(state.settings.autoSave !== false);
});
