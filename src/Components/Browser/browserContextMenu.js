import { listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { useContextMenuStore } from '../../store/contextMenuStore';

// The native adapter sends physical pixels relative to the top-level client.
// devicePixelRatio includes the parent WebView's zoom as well as monitor DPI.
export function contextMenuPosition(payload, pixelRatio = window.devicePixelRatio) {
  const scale = Number.isFinite(pixelRatio) && pixelRatio > 0 ? pixelRatio : 1;
  return { x: payload.x / scale, y: payload.y / scale };
}

export async function installBrowserContextMenu(child, synchronizeLayout, reportError) {
  let disposed = false, active = null;
  const stops = [];
  const store = useContextMenuStore;
  const finish = async (request, restoreFocus) => {
    try {
      await invoke('browser_context_menu_finish', { label: child.label,
        requestId: request.requestId, commandId: request.commandId ?? null });
      if (restoreFocus && !disposed && !active && !store.getState().isOpen) await child.setFocus();
    } catch (error) { if (!disposed) reportError(error); }
  };
  const dismiss = () => {
    if (!active) return;
    active.restoreFocus = false;
    store.getState().closeMenu();
  };
  try {
    // Install listeners before enabling native events or displaying the child.
    stops.push(await listen('browser-context-menu', ({ payload }) => {
      if (disposed || payload.label !== child.label) return;
      if (typeof payload.requestId !== 'string' || !Number.isFinite(payload.x)
          || !Number.isFinite(payload.y) || !Array.isArray(payload.items)) return;
      store.getState().closeMenu();
      const request = { requestId: payload.requestId, restoreFocus: true };
      active = request;
      const { x, y } = contextMenuPosition(payload);
      const options = payload.items.map(item => ({
        ...item,
        // WebView2 uses ampersands for native mnemonic markers.
        label: payload.platform === 'linux' || payload.platform === 'macos'
          ? item.label
          : item.label.replace(/&&|&/g, match => match === '&&' ? '&' : ''),
        onClick: item.isSeparator || item.disabled ? undefined : () => {
          request.commandId = item.commandId;
          // Leave focus with the native print or save dialog.
          if (item.pageOutput) request.restoreFocus = false;
        },
      }));
      store.getState().showMenu(x, y, options, {
        nativeWindowDismiss: payload.nativeWindowDismiss,
        onReady: async menu => {
          // Measure/clip before accepting clicks and moving focus to React.
          await synchronizeLayout();
          if (disposed || active !== request) return;
          await getCurrentWebview().setFocus();
          if (disposed || active !== request) return;
          menu.querySelector('button:not(:disabled)')?.focus();
        },
        onClose: () => {
          if (active !== request) return;
          active = null;
          void finish(request, request.restoreFocus && document.hasFocus());
        },
      });
    }));
    stops.push(await listen('browser-context-menu-dismiss', ({ payload }) => {
      if (payload.label === child.label && payload.requestId === active?.requestId) dismiss();
    }));
    const supported = await invoke('browser_context_menu_install', { label: child.label });
    if (!supported) stops.splice(0).forEach(stop => stop());
    return {
      dismiss,
      async dispose() {
        disposed = true;
        dismiss();
        stops.splice(0).forEach(stop => stop());
        // Also completes any pending deferral if the frontend lost its state.
        await invoke('browser_context_menu_uninstall', { label: child.label });
      },
    };
  } catch (error) {
    disposed = true;
    dismiss();
    stops.forEach(stop => stop());
    throw error;
  }
}
