import { useEffect, useLayoutEffect, useRef } from 'react';
import { createNativeBrowserBridge } from './nativeBrowserBridge';
import { usesNativeBrowser } from './platform';

export function useNativeBrowser({ elementRef, tabId, page, enabled, visible, interactive, onReady, onClosed, onError }) {
    const bridge = useRef(null);
    const latest = useRef(null);
    latest.current = { visible, interactive, onReady, onClosed, onError };
    useEffect(() => {
        if (!usesNativeBrowser() || !enabled || !page) return;
        const current = createNativeBrowserBridge(elementRef.current, { tabId, ...page,
            onReady: label => latest.current.onReady(label),
            onClosed: label => latest.current.onClosed(label),
            onError: error => latest.current.onError(error),
        });
        bridge.current = current;
        current.setVisible(latest.current.visible, latest.current.interactive);
        return () => { bridge.current = null; void current.dispose(); };
    }, [elementRef, tabId, page, enabled]);
    useLayoutEffect(() => { bridge.current?.setVisible(visible, interactive); }, [visible, interactive]);
}
