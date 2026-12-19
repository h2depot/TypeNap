import { useLayoutEffect, useRef } from "react";
import styles from "./TN_MarqueeText.module.css";

/** Scroll overflowing text on hover without moving text that fits. `enabled` accepts a caller's boolean
 * expression; mark a containing element with `data-marquee-trigger` to make
 * hovering/focusing that whole element activate the text as well.
 * `speed` is CSS pixels per second, and `gap` is the space between copies.
 * Set `animateOnFocus={false}` for hover-only activation.
 */
export default function TN_MarqueeText({
    children, enabled = true, speed = 26, gap = 24, animateOnFocus = true,
    as: Element = "span", className = "", style, ...props
}) {
    const rootRef = useRef(null);
    const measureRef = useRef(null);
    const spacing = Number.isFinite(gap) ? Math.max(0, gap) : 24;
    const velocity = Number.isFinite(speed) && speed > 0 ? speed : 26;

    useLayoutEffect(() => {
        const root = rootRef.current;
        const text = measureRef.current;
        let disposed = false;
        const measure = () => {
            if (disposed) return;
            // Use an intrinsic, left-aligned copy and CSS pixel measurements
            // so alignment, ellipsis and workspace transforms cannot skew this.
            root.dataset.overflow = text.scrollWidth > root.clientWidth ? "true" : "false";
            root.style.setProperty("--marquee-duration", `${(text.scrollWidth + spacing) / velocity}s`);
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(root);
        observer.observe(text);
        document.fonts.ready.then(measure);
        return () => {
            disposed = true;
            observer.disconnect();
        };
    }, [children, spacing, velocity]);

    return (
        <Element {...props} ref={rootRef} className={`${styles.root} ${className}`}
            data-enabled={enabled ? "true" : "false"}
            data-animate-on-focus={animateOnFocus ? "true" : "false"}
            style={{ ...style, "--marquee-gap": `${spacing}px` }}>
            <span className={styles.track}>
                {children}
                <span className={styles.repeat} aria-hidden="true">{children}</span>
            </span>
            <span ref={measureRef} className={styles.measure} aria-hidden="true">{children}</span>
        </Element>
    );
}
