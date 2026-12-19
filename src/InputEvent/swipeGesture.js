export const SWIPE_IDLE_MS = 160;
export const DEMO_TABS = ['タブ A · WebView', 'タブ B · 試験ページ', 'タブ C · 試験ページ'];

export function wheelPixels(event, width) {
  const { deltaX, deltaY = 0, deltaMode = 0 } = event;
  if (![deltaX, deltaY].every(Number.isFinite) || ![0, 1, 2].includes(deltaMode) || event.ctrlKey) return null;
  const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? width : 1;
  return { x: deltaX * unit, y: deltaY * unit };
}

export function movePage(position, delta, width, start, count = DEMO_TABS.length) {
  if (width <= 0) return position;
  return Math.max(Math.max(0, start - 1), Math.min(Math.min(count - 1, start + 1), position + delta / width));
}

export function landedPage(position, count = DEMO_TABS.length) {
  return Math.max(0, Math.min(count - 1, Math.round(position)));
}
