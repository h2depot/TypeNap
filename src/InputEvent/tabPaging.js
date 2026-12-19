export const TAB_PAGE_PROGRESS = 'workspace-tab-page-progress';

export function reportTabPageProgress(position = null) {
    window.dispatchEvent(new CustomEvent(TAB_PAGE_PROGRESS, { detail: { position } }));
}

// A native Search WebView is a separate surface; it cannot join the HTML pager.
export function tabPageRange(tabs, selected) {
    let first = selected, last = selected;
    if (selected < 0 || !tabs[selected]) return { first: 0, last: -1 };
    if (tabs[selected].type !== 'search') {
        while (first > 0 && tabs[first - 1].type !== 'search') first--;
        while (last + 1 < tabs.length && tabs[last + 1].type !== 'search') last++;
    }
    return { first, last };
}

export function settledTabIndex(offset, width, first, last) {
    if (width <= 0 || last < first) return first;
    return Math.max(first, Math.min(last, first + Math.round(offset / width)));
}
