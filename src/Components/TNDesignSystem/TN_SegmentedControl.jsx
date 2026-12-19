import './TN_Selection.css';
import { useRef } from 'react';
import TN_Tooltip from './TN_Tooltip';
import styles from './TN_SegmentedControl.module.css';

export default function TN_SegmentedControl({ value, onChange, options, size = 'medium', 'aria-label': ariaLabel }) {
    const buttons = useRef([]);
    const selectedIndex = options.findIndex(option => option.value === value);

    const handleKeyDown = event => {
        let next;
        if (['ArrowRight', 'ArrowDown'].includes(event.key)) next = (selectedIndex + 1) % options.length;
        if (['ArrowLeft', 'ArrowUp'].includes(event.key)) next = (Math.max(0, selectedIndex) + options.length - 1) % options.length;
        if (event.key === 'Home') next = 0;
        if (event.key === 'End') next = options.length - 1;
        if (next === undefined || !options.length) return;
        event.preventDefault();
        onChange(options[next].value);
        buttons.current[next]?.focus();
    };

    if (!options.length) return null;

    return <div data-tn-ui className={`${styles.switcher} ${size === 'small' ? styles.compact : ''}`}
        role="radiogroup" aria-label={ariaLabel} onKeyDown={handleKeyDown}
        style={{ '--segment-index': selectedIndex, '--segment-count': options.length }}>
        {selectedIndex >= 0 && <span className={styles.indicator} aria-hidden="true" />}
        {options.map(({ value: optionValue, label, Icon, content }, index) => {
            const selected = index === selectedIndex;
            return <TN_Tooltip key={optionValue} content={label} position="bottom" subtle>
                <button ref={element => { buttons.current[index] = element; }}
                    type="button" role="radio" aria-label={label} aria-checked={selected}
                    tabIndex={index === Math.max(0, selectedIndex) ? 0 : -1} className={styles.option}
                    onClick={() => onChange(optionValue)}>
                    {Icon ? <Icon size={20} aria-hidden="true" /> : content ?? label}
                </button>
            </TN_Tooltip>;
        })}
    </div>;
}
