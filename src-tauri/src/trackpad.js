(() => {
  if (window.__webviewNapTrackpad) return;
  window.__webviewNapTrackpad = true;
  let lastWheel = -Infinity, route = null;
  const horizontalOwner = event => {
    const path = event.composedPath();
    for (const node of path) {
      if (node.nodeType !== 1) continue;
      const style = getComputedStyle(node);
      // Reserve the entire scrollable control, including either end of its range.
      if (node.clientWidth > 0 && node.scrollWidth > node.clientWidth + 1 &&
          (/^(auto|scroll|overlay)$/.test(style.overflowX) || node === document.scrollingElement)) return true;
    }
    const root = document.scrollingElement;
    return root && root.scrollWidth > root.clientWidth + 1 &&
      !/^(hidden|clip)$/.test(getComputedStyle(root).overflowX);
  };
  window.addEventListener('wheel', event => {
    const now = performance.now();
    if (now - lastWheel > 160) route = null;
    lastWheel = now;
    if (!Number.isFinite(event.deltaX) || !Number.isFinite(event.deltaY)) return;
    if (event.ctrlKey || horizontalOwner(event)) { route = false; return; }
    if (route === false) return;
    // Give the page's wheel handlers a chance to claim this event.
    queueMicrotask(() => {
      if (event.defaultPrevented) { route = false; return; }
      // Lock the owner/axis for this sequence. Small updates are meaningful.
      if (route === null) route = Math.abs(event.deltaX) > Math.abs(event.deltaY);
      if (!route || event.deltaX === 0) return;
      const bridge = window.webkit?.messageHandlers?.napTrackpad ?? window.chrome?.webview;
      bridge?.postMessage(JSON.stringify({
        type: 'webview-nap-trackpad', deltaX: event.deltaX,
        deltaY: event.deltaY, deltaMode: event.deltaMode,
      }));
    });
  }, { passive: true });
})();
