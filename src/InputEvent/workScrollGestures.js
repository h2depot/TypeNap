// Reserve horizontal gestures for the scrollable surface under the pointer.
// Do not use scrollLeft: both ends (including negative RTL offsets) stay locked.
export function horizontalWorkScroll(target, getStyle = globalThis.getComputedStyle) {
    const workTab = target?.closest?.('[data-document-editor-host]') ?? target?.closest?.('[data-workspace-tab-type="work"]');
    if (!workTab) return null;

    for (let element = target; element; element = element.parentElement) {
        if (element.scrollWidth - element.clientWidth > 1 &&
            /^(auto|scroll|overlay)$/.test(getStyle(element).overflowX)) {
            return element;
        }
        if (element === workTab) break;
    }
    return null;
}

export function hasHorizontalWorkScroll(target, getStyle = globalThis.getComputedStyle) {
    return !!horizontalWorkScroll(target, getStyle);
}
