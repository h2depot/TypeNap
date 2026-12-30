import { useEffect } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

// Keep the outer frame in sync with the native window.
export function useWindowFrame() {
    useEffect(() => {
        if (!isTauri()) return;
        const appWindow = getCurrentWindow();
        const root = document.documentElement;
        let active = true, unlistenResize, request = 0;
        let unlistenFocus;
        let focusEventReceived = false;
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
            if (active) { unlistenResize = dispose; void sync(); }
            else dispose();
        }).catch(console.error);
        void appWindow.onFocusChanged(({ payload: focused }) => {
            if (!active) return;
            focusEventReceived = true;
            root.dataset.windowFocused = String(focused);
        }).then(async dispose => {
            if (!active) {
                dispose();
                return;
            }
            unlistenFocus = dispose;
            const focused = await appWindow.isFocused();
            if (active && !focusEventReceived) {
                root.dataset.windowFocused = String(focused);
            }
        }).catch(console.error);
        return () => {
            active = false;
            unlistenResize?.();
            unlistenFocus?.();
            delete root.dataset.windowMode;
            delete root.dataset.windowFocused;
        };
    }, []);
}
