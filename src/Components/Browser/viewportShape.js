// overflow:hidden clips descendants at the padding edge, inside the border.
// Read that same edge and its CSS-normalized elliptical corners for the native view.
export function viewportShape(node, host, style = getComputedStyle(node)) {
    const box = node.getBoundingClientRect();
    const number = value => Math.max(0, parseFloat(value) || 0);
    const border = [style.borderLeftWidth, style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth].map(number);
    const layoutSize = (axis, sides) => {
        const size = number(style[axis]);
        return size ? size + (style.boxSizing === 'border-box' ? 0 :
            sides.reduce((sum, side) => sum + number(style[`padding${side}`]) + number(style[`border${side}Width`]), 0)) : box[axis];
    };
    const width = layoutSize('width', ['Left', 'Right']), height = layoutSize('height', ['Top', 'Bottom']);
    const sx = width ? box.width / width : 1, sy = height ? box.height / height : 1;
    const radius = value => {
        const parts = String(value || '0').trim().split(/\s+/);
        const length = (part, size) => part.endsWith('%') ? number(part) * size / 100 : number(part);
        return { x: length(parts[0], width), y: length(parts[1] || parts[0], height) };
    };
    const corners = [style.borderTopLeftRadius, style.borderTopRightRadius,
        style.borderBottomRightRadius, style.borderBottomLeftRadius].map(radius);
    const [tl, tr, br, bl] = corners;
    const factor = Math.min(1, width / (tl.x + tr.x || 1), width / (bl.x + br.x || 1),
        height / (tl.y + bl.y || 1), height / (tr.y + br.y || 1));
    const borders = [[border[0], border[1]], [border[2], border[1]], [border[2], border[3]], [border[0], border[3]]];
    return {
        x: box.left + border[0] * sx - host.x,
        y: box.top + border[1] * sy - host.y,
        width: Math.max(0, width - border[0] - border[2]) * sx,
        height: Math.max(0, height - border[1] - border[3]) * sy,
        radii: corners.map((r, i) => ({ x: Math.max(0, r.x * factor - borders[i][0]) * sx,
            y: Math.max(0, r.y * factor - borders[i][1]) * sy })),
    };
}
