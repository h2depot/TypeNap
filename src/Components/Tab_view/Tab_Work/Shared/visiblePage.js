// Choose the sheet occupying the most of the viewport, rather than the caret's
// page. This works for both downward progression and negative RTL scrolling.
export function getVisiblePage(viewport, pages) {
    let current = 1;
    let largestArea = 0;
    let nearest = Infinity;
    const centerX = (viewport.left + viewport.right) / 2;
    const centerY = (viewport.top + viewport.bottom) / 2;
    for (const { page, rect } of pages) {
        const width = Math.max(0, Math.min(viewport.right, rect.right) - Math.max(viewport.left, rect.left));
        const height = Math.max(0, Math.min(viewport.bottom, rect.bottom) - Math.max(viewport.top, rect.top));
        const area = width * height;
        if (!area) continue;
        const distance = Math.hypot((rect.left + rect.right) / 2 - centerX, (rect.top + rect.bottom) / 2 - centerY);
        if (area > largestArea + .5 || Math.abs(area - largestArea) <= .5 && distance < nearest) {
            current = page;
            largestArea = area;
            nearest = distance;
        }
    }
    return current;
}
