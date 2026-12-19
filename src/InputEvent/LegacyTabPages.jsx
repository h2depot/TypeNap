import { useLayoutEffect, useRef, useState } from 'react';
import { tabPageRange, settledTabIndex, reportTabPageProgress } from './tabPaging';
import { horizontalWorkScroll } from './workScrollGestures';
import { isContentZoomed } from './contentZoom';
import './TabPages.css';

// Let WebView2 own the gesture and inertia. JS only mounts previews and commits
// the selected tab after snapping, so an unfinished swipe can return naturally.
export default function TabPages({ tabs, selectedIndex, isActive, onSelect, keepMounted, children }) {
    const scroller = useRef(null);
    const composing = useRef(false);
    const containedScroll = useRef(null);
    const tracking = useRef(false);
    const [previewIndex, setPreviewIndex] = useState(null);
    const { first, last } = tabPageRange(tabs, selectedIndex);
    const latest = useRef(null);
    latest.current = { tabs, selectedIndex, isActive, onSelect, first, last };

    // Clicks, shortcuts, tab removal/reordering, and window resizing cancel any
    // unfinished swipe and align to the selected tab without traversing others.
    const order = tabs.map(tab => tab.id).join(',');
    useLayoutEffect(() => {
        const element = scroller.current;
        composing.current = false;
        const align = () => {
            tracking.current = false;
            const state = latest.current;
            element.scrollTo({ left: Math.max(0, state.selectedIndex - state.first) * element.clientWidth, behavior: 'instant' });
            setPreviewIndex(null);
            reportTabPageProgress();
        };
        align();
        const resize = new ResizeObserver(align);
        resize.observe(element);
        const finish = event => {
            if (event.target !== element) return;
            const state = latest.current;
            if (!state.isActive || !element.clientWidth) return;
            const index = settledTabIndex(element.scrollLeft, element.clientWidth, state.first, state.last);
            // A resize/hidden workspace can interrupt scroll snapping. Only
            // commit a page that actually reached its boundary.
            if (Math.abs(element.scrollLeft - (index - state.first) * element.clientWidth) > 1) return;
            setPreviewIndex(null);
            if (index !== state.selectedIndex) state.onSelect(index);
            tracking.current = false;
            reportTabPageProgress();
        };
        const guardWheel = event => {
            const previous = containedScroll.current;
            if (previous) previous.element.style.overscrollBehaviorX = previous.value;
            containedScroll.current = null;
            if (event.ctrlKey || !event.deltaX) return;
            const target = event.target;
            const table = target.closest?.('.tabular__scroll');
            const ownScroll = horizontalWorkScroll(target) || (table && table.scrollWidth > table.clientWidth ? table : null);
            // Contain only a surface that really scrolls horizontally. Applying
            // this to every editor container would also swallow tab swipes.
            if (ownScroll) {
                containedScroll.current = { element: ownScroll, value: ownScroll.style.overscrollBehaviorX };
                ownScroll.style.overscrollBehaviorX = 'contain';
                return;
            }
            if (composing.current || isContentZoomed(target) ||
                target.closest?.('header, nav, aside, [role="toolbar"], .graph-map') ||
                document.querySelector('[role="dialog"], [role="menu"]')) event.preventDefault();
        };
        element.addEventListener('scrollend', finish);
        element.addEventListener('wheel', guardWheel, { capture: true, passive: false });
        return () => {
            resize.disconnect();
            element.removeEventListener('scrollend', finish);
            element.removeEventListener('wheel', guardWheel, { capture: true });
            const previous = containedScroll.current;
            if (previous) previous.element.style.overscrollBehaviorX = previous.value;
            containedScroll.current = null;
            reportTabPageProgress();
        };
    }, [selectedIndex, order, isActive, first]);

    return <div ref={scroller} className="tab-pages tab-pages--legacy" data-tab-pages
        onCompositionStartCapture={() => { composing.current = true; }}
        onCompositionEndCapture={() => { composing.current = false; }}
        onScroll={event => {
            const element = event.currentTarget;
            if (element.clientWidth) {
                setPreviewIndex(settledTabIndex(element.scrollLeft, element.clientWidth, first, last));
                const position = first + element.scrollLeft / element.clientWidth;
                // Click alignment is already at the selected page; leave the
                // header's own transition running in that case.
                if (Math.abs(position - selectedIndex) > .001) tracking.current = true;
                if (tracking.current) reportTabPageProgress(position);
            }
        }}>
        {tabs.map((tab, index) => {
            const selected = index === selectedIndex;
            const inRange = index >= first && index <= last;
            const visible = isActive && (selected || (inRange && previewIndex !== null && Math.abs(index - previewIndex) <= 1));
            return <div key={tab.id} className="tab-pages__page" data-workspace-tab-type={tab.type}
                data-tab-page={tab.id} inert={!isActive || !selected}
                aria-hidden={!isActive || !selected}
                style={{ display: inRange ? undefined : 'none' }}>
                <div className="tab-pages__body" hidden={!visible}>
                    {(visible || keepMounted(tab)) && children(tab, { isActive: isActive && selected, isVisible: visible })}
                </div>
            </div>;
        })}
    </div>;
}
