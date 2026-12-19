import styles from './TN_Appear.module.css';

/** Fade and rise on mount, or when `ready` becomes true. `index` staggers list entries. */
export default function TN_Appear({
    children, ready = true, index = 0, as: Element = 'div', className = '', style, ...props
}) {
    const order = Number.isFinite(index) ? Math.max(0, index) : 0;
    // Approach the delay limit gradually instead of grouping later cards at a hard cap.
    const delay = Math.round(420 * order / (order + 8));

    return <Element {...props}
        className={`${styles.root} ${ready ? styles.ready : ''} ${className}`}
        style={{ ...style, '--tn-appear-delay': `${delay}ms` }}>
        {children}
    </Element>;
}
