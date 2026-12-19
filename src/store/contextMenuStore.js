import { create } from "zustand";

export const useContextMenuStore = create((set, get) => ({
    isOpen: false,
    x: 0,
    y: 0,
    options: [],
    onReady: null,
    onClose: null,
    closeOnBlur: () => {
        if (!get().nativeWindowDismiss) get().closeMenu();
    },
    showMenu: (x, y, options, lifecycle = {}) => {
        get().closeMenu();
        set({ nativeWindowDismiss: lifecycle.nativeWindowDismiss === true, isOpen: true, x, y, options, onReady: lifecycle.onReady ?? null,
            onClose: lifecycle.onClose ?? null });
    },
    closeMenu: () => {
        const onClose = get().onClose;
        set({ nativeWindowDismiss: false, isOpen: false, onClose: null, onReady: null });
        onClose?.();
    },
}));
