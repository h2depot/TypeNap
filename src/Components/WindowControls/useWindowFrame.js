import { useEffect } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

// Keep the outer frame consistent even when the OS changes the window state.
export function useWindowFrame() {
    useEffect(() => {
        if (!isTauri()) return;
        const appWindow = getCurrentWindow();
        const root = document.documentElement;
        let active = true, unlisten, request = 0;
        const sync = async () => {
            const current = ++request;
            try {
                const [maximized, fullscreen] = await Promise.all([
                    appWindow.isMaximized(), appWindow.isFullscreen(),
                ]);
                if (active && current === request) {
                    root.dataset.windowMode = fullscreen ? 'fullscreen' : maximized ? 'maximized' : 'windowed';
                }
            } catch (error) {
                console.error('Failed to read window frame state:', error);
            }
        };
        root.dataset.windowMode = 'windowed';
        void appWindow.onResized(sync).then(dispose => {
            if (active) { unlisten = dispose; void sync(); }
            else dispose();
        }).catch(console.error);
        return () => {
            active = false;
            unlisten?.();
            delete root.dataset.windowMode;
        };
    }, []);
}
