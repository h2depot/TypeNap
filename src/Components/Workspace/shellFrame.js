// Paint the shell's four strips and four corner patches. These are background
// geometry only: no mask or clipping operation touches React's content tree.
export function shellFramePath(width, height, viewport) {
    const rect = (x, y, w, h) => w > 0 && h > 0 ? `M${x} ${y}h${w}v${h}h${-w}Z` : '';
    if (!viewport) return rect(0, 0, width, height);
    const { x, y, width: w, height: h, radii: [tl, tr, br, bl] } = viewport;
    const right = x + w, bottom = y + h;
    return [
        rect(0, 0, width, y), rect(0, bottom, width, height - bottom),
        rect(0, y, x, h), rect(right, y, width - right, h),
        tl.x && tl.y ? `M${x} ${y}h${tl.x}A${tl.x} ${tl.y} 0 0 0 ${x} ${y + tl.y}Z` : '',
        tr.x && tr.y ? `M${right} ${y}v${tr.y}A${tr.x} ${tr.y} 0 0 0 ${right - tr.x} ${y}Z` : '',
        br.x && br.y ? `M${right} ${bottom}h${-br.x}A${br.x} ${br.y} 0 0 0 ${right} ${bottom - br.y}Z` : '',
        bl.x && bl.y ? `M${x} ${bottom}v${-bl.y}A${bl.x} ${bl.y} 0 0 0 ${x + bl.x} ${bottom}Z` : '',
    ].join(' ');
}
