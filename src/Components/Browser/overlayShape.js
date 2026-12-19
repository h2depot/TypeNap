export function overlayShape(node, rect, origin) {
  const point = (x, y) => ({ x: x - origin.x, y: y - origin.y });
  if (node.dataset?.browserOverlay === 'diamond') {
    return { points: [point(rect.left + rect.width / 2, rect.top),
      point(rect.right, rect.top + rect.height / 2),
      point(rect.left + rect.width / 2, rect.bottom),
      point(rect.left, rect.top + rect.height / 2)] };
  }
  const css = getComputedStyle(node);
  const sx = rect.width / (node.offsetWidth || rect.width || 1);
  const sy = rect.height / (node.offsetHeight || rect.height || 1);
  const radius = value => {
    const parts = String(value || '0').split(/\s+/);
    const length = (v, size, scale) => v.endsWith('%') ? parseFloat(v) * size / 100 : (parseFloat(v) || 0) * scale;
    return [length(parts[0], rect.width, sx), length(parts[1] || parts[0], rect.height, sy)];
  };
  const radii = [css.borderTopLeftRadius, css.borderTopRightRadius,
    css.borderBottomRightRadius, css.borderBottomLeftRadius].map(radius);
  const [tl, tr, br, bl] = radii;
  const factor = Math.min(1, rect.width / (tl[0] + tr[0] || 1), rect.width / (bl[0] + br[0] || 1),
    rect.height / (tl[1] + bl[1] || 1), rect.height / (tr[1] + br[1] || 1));
  // Use native curves for uniform corners; retain polygon support for asymmetric CSS.
  if (radii.every(([rx, ry]) => rx === tl[0] && ry === tl[1])) {
    return { round_radius: { x: tl[0] * factor, y: tl[1] * factor } };
  }
  const points = [];
  radii.forEach(([rx, ry], corner) => {
    rx *= factor; ry *= factor;
    const cx = corner === 0 || corner === 3 ? rect.left + rx : rect.right - rx;
    const cy = corner < 2 ? rect.top + ry : rect.bottom - ry;
    for (let step = 0; step <= 8; step++) {
      const angle = Math.PI + corner * Math.PI / 2 + step * Math.PI / 16;
      points.push(point(cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry));
    }
  });
  return { points };
}
