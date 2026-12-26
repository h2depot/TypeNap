import { isTauri } from '@tauri-apps/api/core';
import { platform } from '@tauri-apps/plugin-os';

export const usesGtkBrowser = () => isTauri() && platform() === 'linux';
export const usesNativeBrowser = () => isTauri() && (platform() === 'windows' || usesGtkBrowser());
