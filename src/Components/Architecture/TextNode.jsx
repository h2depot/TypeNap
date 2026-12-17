import { EllipsisVertical } from '../../assets/IconList';
import { TN_IconButton, TN_MarqueeText, TN_Menu } from '../TNDesignSystem';
import { useTNTheme } from '../TNDesignSystem/theme';
import styles from './ArchitectureNodes.module.css';

/** number is displayed as supplied; pass "01" to keep leading zeroes. */
export default function TextNode({
    number,
    name,
    menuItems = [],
    menuLabel = `${name}のメニュー`,
    theme: themeOverride,
    className = '',
    rowRef,
    rowProps = {},
    contentProps = {},
    dragging = false,
    ...props
}) {
    const theme = useTNTheme(themeOverride);

    return <div {...props} {...rowProps} ref={rowRef} className={`${styles.node} ${styles.row} ${styles.textRow} ${className}`}
        data-theme={theme} data-dragging={dragging || undefined}>
        <div {...contentProps} data-tn-ui data-marquee-trigger className={styles.main}>
            <span className={styles.number}>{number}</span>
            <TN_MarqueeText className={styles.name} animateOnFocus={false}>{name}</TN_MarqueeText>
        </div>
        <TN_Menu size="small" theme={theme} items={menuItems} trigger={
            <TN_IconButton theme={theme} icon={<EllipsisVertical size={18} aria-hidden="true" />}
                data-architecture-menu
                variant="ghost" subtle size="small" borderRadius="8px" className={styles.menuButton}
                whileTap={{ scale: 0.94 }}
                style={{ width: '32px', height: '32px', boxShadow: 'none' }}
                aria-label={menuLabel} title={menuLabel} />
        } />
    </div>;
}
