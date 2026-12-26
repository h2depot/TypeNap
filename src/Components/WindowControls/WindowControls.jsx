import React, { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { platform } from "@tauri-apps/plugin-os";
import { Minus, Square, Copy, X, Maximize2, Minimize2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import styles from "./WindowControls.module.css";

const readExpandedState = (appWindow) => platform() === "macos"
    ? appWindow.isFullscreen()
    : appWindow.isMaximized();

export default function WindowControls({ standalone = false }) {
    const { t } = useTranslation();
    const mac = isTauri() && platform() === "macos";
    const [maximized, setMaximized] = useState(false);

    useEffect(() => {
        if (!isTauri()) return;
        const appWindow = getCurrentWindow();
        let active = true;
        let unlisten;
        const sync = async () => {
            try {
                const value = await readExpandedState(appWindow);
                if (active) setMaximized(value);
            } catch (error) {
                console.error("Failed to read window state:", error);
            }
        };
        sync();
        appWindow.onResized(sync).then((dispose) => {
            if (active) unlisten = dispose;
            else dispose();
        }).catch(console.error);
        return () => { active = false; unlisten?.(); };
    }, []);

    const run = async (action) => {
        if (!isTauri()) return;
        try {
            const appWindow = getCurrentWindow();
            if (action === "toggleMaximize" && platform() === "macos") {
                await appWindow.setFullscreen(!await appWindow.isFullscreen());
            } else {
                await appWindow[action]();
            }
            if (action === "toggleMaximize") setMaximized(await readExpandedState(appWindow));
        } catch (error) {
            console.error(`Window action ${action} failed:`, error);
        }
    };

    const expandLabel = mac
        ? t(maximized ? "windowControls.exitFullscreen" : "windowControls.enterFullscreen")
        : t(maximized ? "windowControls.restore" : "windowControls.maximize");
    const actions = mac ? [
        ["close", t("windowControls.close"), X, styles.trafficClose],
        ["minimize", t("windowControls.minimize"), Minus, styles.trafficMinimize],
        ["toggleMaximize", expandLabel, maximized ? Minimize2 : Maximize2, styles.trafficExpand],
    ] : [
        ["minimize", t("windowControls.minimize"), Minus],
        ["toggleMaximize", expandLabel, maximized ? Copy : Square],
        ["close", t("windowControls.close"), X],
    ];

    return (
        <div className={`${standalone ? styles.standalone : styles.controls} ${mac ? styles.mac : ""}`}>
            {standalone && !mac && <div className={styles.dragRegion} data-tauri-drag-region />}
            {actions.map(([action, label, Icon, colorClass]) => (
                <button key={action} type="button" aria-label={label} title={label}
                    className={`${styles.button} ${mac ? `${styles.trafficButton} ${colorClass}` : action === "close" ? styles.close : ""}`}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={() => run(action)}>
                    <Icon size={mac ? 9 : 16} strokeWidth={mac ? 2.8 : 2} aria-hidden="true" />
                </button>
            ))}
            {standalone && mac && <div className={styles.dragRegion} data-tauri-drag-region />}
        </div>
    );
}
