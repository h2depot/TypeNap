// Reserve horizontal gestures for the scrollable surface under the pointer.
// Do not use scrollLeft: both ends (including negative RTL offsets) stay locked.
export function hasHorizontalWorkScroll(target, getStyle = globalThis.getComputedStyle) {
    const workTab = target?.closest?.('[data-document-editor-host]') ?? target?.closest?.('[data-workspace-tab-type="work"]');
    if (!workTab) return false;

    for (let element = target; element; element = element.parentElement) {
        if (element.scrollWidth - element.clientWidth > 1 &&
            /^(auto|scroll|overlay)$/.test(getStyle(element).overflowX)) {
            return true;
        }
        if (element === workTab) break;
    }
    return false;
}
