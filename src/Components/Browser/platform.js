import { isTauri } from '@tauri-apps/api/core';
import { platform } from '@tauri-apps/plugin-os';

export const usesGtkBrowser = () => isTauri() && platform() === 'linux';
export const usesMacBrowser = () => isTauri() && platform() === 'macos';
export const usesWindowsBrowser = () => isTauri() && platform() === 'windows';
export const usesNativeBrowser = () => usesWindowsBrowser() || usesGtkBrowser() || usesMacBrowser();
