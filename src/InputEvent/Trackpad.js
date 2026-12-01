import { useEffect, useRef } from "react";
import { useTabStore } from "../store/tabStore";
import { hasHorizontalWorkScroll } from './workScrollGestures';
import { handleContentWheel, isContentZoomed } from './contentZoom';

export default function Trackpad() {
    const lastTriggerTime = useRef(0);
    const cooldownMs = 200; 

    useEffect(() => {
        const handleWheel = (event) => {
            if (event.ctrlKey || event.defaultPrevented || isContentZoomed(event.target)) return;
            // Only tab content accepts swipes; the tab header and navigation rail stay scrollable.
            if (!event.target?.closest?.('[data-workspace-tab-content]')) return;
            if (event.target.closest('header, nav, aside, [role="toolbar"]')) return;
            if (document.querySelector('[role="dialog"], [role="menu"]')) return;

            // Let the Work editor consume the entire swipe, even at a page edge.
            if (hasHorizontalWorkScroll(event.target)) return;

            // Only reserve gestures over the rounded table when it overflows horizontally.
            const tableScroll = event.target?.closest?.('.tabular__scroll');
            if (tableScroll && tableScroll.scrollWidth > tableScroll.clientWidth) return;
            if (Math.abs(event.deltaX) < 20) return;

            const now = Date.now();
            if (now - lastTriggerTime.current < cooldownMs) return;

            const { appMode, tabsList, selectedIndex, setSelectedIndex } = useTabStore.getState();
            const count = tabsList.length;
            if (appMode !== "workspace" || count <= 1) return;

            lastTriggerTime.current = now;

            if (event.deltaX < -20) {
                setSelectedIndex((selectedIndex + 1) % count);
            } else if (event.deltaX > 20) {
                setSelectedIndex((selectedIndex - 1 + count) % count);
            }
        };

        window.addEventListener("wheel", handleWheel, { passive: true });
        window.addEventListener("wheel", handleContentWheel, { passive: false, capture: true });

        return () => {
            window.removeEventListener("wheel", handleWheel);
            window.removeEventListener("wheel", handleContentWheel, { capture: true });
        };
    }, []);

    return null;
}
