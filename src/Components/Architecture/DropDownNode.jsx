import { Children, useId, useState } from 'react';
import { EllipsisVertical } from '../../assets/IconList';
import { TN_IconButton, TN_MarqueeText, TN_Menu } from '../TNDesignSystem';
import { TNThemeContext, useTNTheme } from '../TNDesignSystem/theme';
import styles from './ArchitectureNodes.module.css';

/** Nest DropDownNode and TextNode in children to compose an outline. */
export default function DropDownNode({
    name,
    children,
    expanded,
    defaultExpanded = true,
    onExpandedChange,
    menuItems = [],
    menuLabel = `${name}のメニュー`,
    grade = 2,
    variant = 'group',
    theme: themeOverride,
    className = '',
    rowRef,
    rowProps = {},
    contentProps = {},
    dragging = false,
    ...props
}) {
    const theme = useTNTheme(themeOverride);
    const [internalExpanded, setInternalExpanded] = useState(defaultExpanded);
    const isExpanded = expanded ?? internalExpanded;
    const childrenId = useId();
    const nodeGrade = Number.isFinite(grade) ? Math.min(6, Math.max(1, Math.round(grade))) : 2;
    const childNodes = Children.toArray(children);

    const toggle = () => {
        const next = !isExpanded;
        if (expanded === undefined) setInternalExpanded(next);
        onExpandedChange?.(next);
    };

    return <TNThemeContext.Provider value={theme}>
        <section {...props} className={`${styles.node} ${className}`} data-theme={theme} data-grade={nodeGrade} data-dragging={dragging || undefined}>
            <div {...rowProps} ref={rowRef} className={`${styles.row} ${styles.groupRow}`} data-grade={nodeGrade} data-variant={variant}>
                <button {...contentProps} type="button" data-tn-ui data-marquee-trigger className={styles.main} onClick={toggle}
                    aria-expanded={isExpanded} aria-controls={childrenId}>
                    <span className={styles.triangle} aria-hidden="true">{isExpanded ? '▼' : '▶'}</span>
                    <TN_MarqueeText as="strong" className={styles.name} animateOnFocus={false}>{name}</TN_MarqueeText>
                </button>
                <TN_Menu size="small" theme={theme} items={menuItems} trigger={
                    <TN_IconButton theme={theme} icon={<EllipsisVertical size={18} aria-hidden="true" />}
                        data-architecture-menu
                        variant="ghost" subtle size="small" borderRadius="8px" className={styles.menuButton}
                        whileTap={{ scale: 0.94 }}
                        style={{ width: '32px', height: '32px', boxShadow: 'none' }}
                        aria-label={menuLabel} title={menuLabel} />
                } />
            </div>
            <div id={childrenId} className={styles.children} hidden={!isExpanded}>
                {childNodes.map((child, index) => <div key={child.key ?? index} className={styles.branch}>
                    {child}
                </div>)}
            </div>
        </section>
    </TNThemeContext.Provider>;
}
