import { useId } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check } from '../../assets/IconList';
import styles from './TN_ColorPalette.module.css';

// Options: { value, color, label, foreground?, icon? }. Labeled palettes use
// native radios; compact palettes use toggle buttons and may include actions.
export default function TN_ColorPalette({ options, value, onChange, disabled = false,
    variant = 'compact', autoFocusValue, children, className = '', ...groupProps }) {
    const name = useId();
    const labeled = variant === 'labeled';
    return <div role={labeled ? 'radiogroup' : 'group'} {...groupProps}
        className={`${styles.palette} ${labeled ? styles.labeled : ''} ${className}`}>
        {options.map((option) => {
            const selected = value === option.value;
            const swatchStyle = { backgroundColor: option.color, color: option.foreground || 'var(--tn-text)' };
            if (labeled) return <label key={option.value} className={styles.option}>
                <input type="radio" name={name} value={option.value} checked={selected}
                    disabled={disabled} onChange={() => onChange(option.value)}
                    autoFocus={autoFocusValue !== undefined && autoFocusValue === option.value} />
                <span className={styles.tile} style={swatchStyle} aria-hidden="true">
                    {selected ? <Check size={20} /> : option.icon}
                </span>
                <span>{option.label}</span>
            </label>;
            return <button key={option.value} type="button" className={styles.swatch}
                style={swatchStyle} aria-label={option.label} title={option.label}
                aria-pressed={selected} disabled={disabled}
                autoFocus={autoFocusValue !== undefined && autoFocusValue === option.value}
                onClick={() => onChange(option.value)}>
                {option.icon}
                <AnimatePresence>{selected && <motion.span className={styles.selection}
                    aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                    transition={{ duration: .25, ease: 'easeOut' }} />}</AnimatePresence>
            </button>;
        })}
        {children}
    </div>;
}
