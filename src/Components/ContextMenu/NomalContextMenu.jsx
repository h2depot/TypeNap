import React, { useRef, useLayoutEffect, useState } from "react";
import styles from "./NomalContextMenu.module.css";
import { useContextMenuStore } from "../../store/contextMenuStore";
import TabLauncher from "../Workspace/TabLauncher";
import { RightArrow } from "../../assets/IconList";

const NomalContextMenu = () => {
    const { isOpen, x, y, options, closeMenu } = useContextMenuStore();
    const menuRef = useRef(null);
    const [coords, setCoords] = useState({ x: 0, y: 0 });
    const [isMeasured, setIsMeasured] = useState(false);
    const [submenuAnchor, setSubmenuAnchor] = useState(null);

    useLayoutEffect(() => {
        if (!isOpen) {
            setIsMeasured(false);
            setSubmenuAnchor(null);
            return;
        }

        if (menuRef.current) {
            const rect = menuRef.current.getBoundingClientRect();
            const winWidth = window.innerWidth;
            const winHeight = window.innerHeight;

            let adjustedX = x;
            let adjustedY = y;

            // Collision detection with screen edges
            if (x + rect.width > winWidth) {
                adjustedX = winWidth - rect.width - 12;
            }
            if (y + rect.height > winHeight) {
                adjustedY = winHeight - rect.height - 12;
            }

            // Ensure coordinates are not negative
            adjustedX = Math.max(12, adjustedX);
            adjustedY = Math.max(12, adjustedY);

            setCoords({ x: adjustedX, y: adjustedY });
            setIsMeasured(true);
        }
    }, [isOpen, x, y, options]);

    const handleItemClick = (e, onClick) => {
        e.stopPropagation();
        if (onClick) onClick();
        closeMenu();
    };

    return (
        <>
            {isOpen && (
                <div
                    ref={menuRef}
                    id="nomal-context-menu"
                    onMouseLeave={() => setSubmenuAnchor(null)}
                    style={{
                        position: "fixed",
                        left: isMeasured ? coords.x : x,
                        top: isMeasured ? coords.y : y,
                        opacity: isMeasured ? 1 : 0,
                        zIndex: 99999,
                        pointerEvents: isMeasured ? "auto" : "none",
                    }}
                >
                    <div
                        style={{
                            minWidth: "180px",
                            backgroundColor: "var(--tn-dialog-bg)",
                            backdropFilter: "blur(12px)",
                            border: "2px solid var(--tn-border)",
                            borderRadius: "14px",
                            boxShadow: "var(--tn-shadow-large)",
                            padding: "6px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "2px",
                            userSelect: "none",
                            WebkitUserSelect: "none",
                        }}
                    >
                        {options.map((item, idx) => {
                            if (item.isSeparator) {
                                return (
                                    <div
                                        key={`sep-${idx}`}
                                        style={{
                                            height: "1px",
                                            background: "var(--tn-border-light)",
                                            margin: "4px 8px",
                                        }}
                                    />
                                );
                            }

                            const Icon = item.icon;
                            return (
                                <button
                                    key={`item-${idx}`}
                                    className={styles.item}
                                    disabled={item.disabled}
                                    aria-haspopup={item.submenu ? "dialog" : undefined}
                                    aria-expanded={item.submenu ? Boolean(submenuAnchor) : undefined}
                                    onMouseEnter={(e) => setSubmenuAnchor(item.submenu && !item.disabled ? e.currentTarget : null)}
                                    onFocus={(e) => setSubmenuAnchor(item.submenu && !item.disabled ? e.currentTarget : null)}
                                    onKeyDown={(e) => {
                                        if (item.submenu && e.key === "ArrowRight") {
                                            e.preventDefault();
                                            setSubmenuAnchor(e.currentTarget);
                                            document.querySelector('#tab-launcher input')?.focus();
                                        }
                                    }}
                                    onClick={(e) => item.submenu ? setSubmenuAnchor(e.currentTarget) : handleItemClick(e, item.onClick)}
                                    style={{
                                        display: "flex",
                                        alignItems: "center",
                                        gap: "8px",
                                        justifyContent: "flex-start",
                                        width: "100%",
                                        padding: "8px 12px",
                                        border: "none",
                                        color: item.isDanger ? "#ef4444" : "var(--tn-text)",
                                        fontSize: "13px",
                                        fontWeight: 'var(--font-weight-ui)',
                                        borderRadius: "8px",
                                        cursor: item.disabled ? "not-allowed" : "pointer",
                                        opacity: item.disabled ? 0.45 : 1,
                                        textAlign: "left",
                                    }}
                                >
                                    {Icon && <Icon size={16} style={{ flexShrink: 0 }} aria-hidden="true" />}
                                    {item.label}
                                    {item.submenu && <RightArrow size={16} style={{ marginLeft: "auto" }} aria-hidden="true" />}
                                </button>
                            );
                        })}
                    </div>
                    {submenuAnchor && <TabLauncher contextAnchor={submenuAnchor} onDismiss={closeMenu} />}
                </div>
            )}
        </>
    );
};

export default NomalContextMenu;
