import { isTauri } from '@tauri-apps/api/core';
export const usesNativeBrowser = () => isTauri() && /Win/.test(navigator.platform);
