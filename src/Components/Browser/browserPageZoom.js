import { invoke } from '@tauri-apps/api/core';
import { usesWindowsBrowser } from './platform';

export const supportsBrowserPageZoom = usesWindowsBrowser;

export const browserPageZoom = (label, action) => invoke('browser_page_zoom', { label, action });
