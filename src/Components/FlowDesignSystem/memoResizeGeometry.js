export const MEMO_MIN_WIDTH = 180
export const MEMO_MIN_HEIGHT = 100

// Resize in the card's own axes, preserving the opposite corner even on rotated stamps.
export function memoResizeGeometry({ width, height, direction, dx, dy, rotation = 0, scale = 1 }) {
  const radians = rotation * Math.PI / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const localX = dx * cos + dy * sin
  const localY = -dx * sin + dy * cos
  const horizontal = direction.includes('left') ? -1 : direction.includes('right') ? 1 : 0
  const vertical = direction.includes('top') ? -1 : direction.includes('bottom') ? 1 : 0
  const nextWidth = horizontal ? Math.max(MEMO_MIN_WIDTH, Math.round(width + horizontal * localX)) : width
  const nextHeight = vertical ? Math.max(MEMO_MIN_HEIGHT, Math.round(height + vertical * localY)) : height
  const dw = nextWidth - width
  const dh = nextHeight - height
  const x = (horizontal * dw * cos - vertical * dh * sin - dw) / 2
  const y = (horizontal * dw * sin + vertical * dh * cos - dh) / 2
  return {
    width: nextWidth,
    height: nextHeight,
    positionOffset: { x: x * scale, y: y * scale },
    previewOffset: { x: x * cos + y * sin, y: -x * sin + y * cos },
  }
}
